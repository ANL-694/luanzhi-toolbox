use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

const MAX_MIDI_BYTES: u64 = 64 * 1024 * 1024;
const MAX_SPEED: f64 = 2.0;
const MIN_SPEED: f64 = 0.25;
const MAX_LIBRARY_ITEMS: usize = 500;
const MAX_FOLDER_SCAN_ITEMS: usize = 5000;
const MAX_SCAN_DEPTH: usize = 12;
const PREVIEW_PREFIX: &str = "harmonica-preview-";
const ENGINE_RELATIVE_PATH: &str = "resources/harmonica/hsc.exe";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HarmonicaOptions {
    pub speed: f64,
    pub timing_profile: String,
    pub transpose: Option<i32>,
    pub reduction: String,
}

impl Default for HarmonicaOptions {
    fn default() -> Self {
        Self {
            speed: 1.0,
            timing_profile: "df.reference".to_string(),
            transpose: None,
            reduction: "Highest".to_string(),
        }
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportCounter {
    pub id: String,
    pub value: i64,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionReport {
    pub title: String,
    pub grade: String,
    pub playability: u32,
    pub transpose: i32,
    pub source_notes: u32,
    pub audible_notes: u32,
    pub dropped: u32,
    #[serde(default)]
    pub folded: u32,
    #[serde(default)]
    pub merged: u32,
    #[serde(default)]
    pub shifted: u32,
    #[serde(default)]
    pub modifier_events: u32,
    #[serde(default)]
    pub exclusive_swaps: u32,
    #[serde(default)]
    pub effective_ceiling_nps: f64,
    #[serde(default)]
    pub p95_nps: f64,
    pub profile_verified_in_game: bool,
    #[serde(default)]
    pub counters: Vec<ReportCounter>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionResult {
    pub report: ConversionReport,
    pub notation: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySong {
    pub path: String,
    pub name: String,
    pub is_available: bool,
    pub last_opened_utc: Value,
}

#[derive(Debug, Deserialize, Serialize)]
struct LibraryEntry {
    #[serde(rename = "Path", alias = "path")]
    path: String,
    #[serde(
        rename = "LastOpenedUtc",
        alias = "lastOpenedUtc",
        alias = "last_opened_utc",
        default
    )]
    last_opened_utc: Value,
}

fn validate_midi_path(path: &Path) -> Result<(), String> {
    if !matches!(
        path.extension()
            .and_then(|extension| extension.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("mid" | "midi")
    ) {
        return Err("请选择 MIDI 文件（.mid 或 .midi）。".to_string());
    }

    let metadata =
        std::fs::metadata(path).map_err(|error| format!("无法读取 MIDI 文件：{error}"))?;
    if !metadata.is_file() {
        return Err("所选路径不是文件。".to_string());
    }
    if metadata.len() > MAX_MIDI_BYTES {
        return Err("MIDI 文件不能超过 64 MiB。".to_string());
    }

    Ok(())
}

fn validate_options(options: &HarmonicaOptions) -> Result<(), String> {
    if !options.speed.is_finite() || !(MIN_SPEED..=MAX_SPEED).contains(&options.speed) {
        return Err("速度需在 0.25 到 2.0 之间。".to_string());
    }
    if !matches!(
        options.timing_profile.as_str(),
        "df.reference" | "df.conservative"
    ) {
        return Err("请选择有效的时序方案。".to_string());
    }
    if !matches!(
        options.reduction.as_str(),
        "Highest" | "Lowest" | "Loudest" | "TrackPriority"
    ) {
        return Err("请选择有效的复音处理方式。".to_string());
    }
    if options
        .transpose
        .is_some_and(|value| !(-24..=24).contains(&value))
    {
        return Err("手动移调需在 -24 到 +24 个半音之间。".to_string());
    }

    Ok(())
}

fn append_conversion_options(args: &mut Vec<OsString>, options: &HarmonicaOptions) {
    args.extend([
        OsString::from("--speed"),
        OsString::from(options.speed.to_string()),
        OsString::from("--timing"),
        OsString::from(options.timing_profile.as_str()),
        OsString::from("--reduce"),
        OsString::from(options.reduction.as_str()),
    ]);
    if let Some(transpose) = options.transpose {
        args.push(OsString::from("--transpose"));
        args.push(OsString::from(transpose.to_string()));
    }
}

fn engine_path(app: &AppHandle) -> Result<PathBuf, String> {
    let resource_dir = app
        .path()
        .resource_dir()
        .map_err(|error| format!("无法定位应用资源目录：{error}"))?;
    let mut candidates = vec![
        resource_dir.join("harmonica").join("hsc.exe"),
        resource_dir.join(ENGINE_RELATIVE_PATH),
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("harmonica")
            .join("hsc.exe"),
    ];

    if let Ok(executable) = std::env::current_exe() {
        if let Some(parent) = executable.parent() {
            candidates.push(parent.join("harmonica").join("hsc.exe"));
            candidates.push(parent.join(ENGINE_RELATIVE_PATH));
        }
    }

    candidates
        .into_iter()
        .find(|candidate| candidate.is_file())
        .ok_or_else(|| {
            "口琴引擎未随程序安装。请先构建 HarmonicaScript 引擎，再启动工具箱。".to_string()
        })
}

fn cache_directory(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("无法定位应用缓存目录：{error}"))?
        .join("harmonica");

    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("无法创建口琴缓存目录：{error}"))?;
    Ok(directory)
}

fn library_index_path(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?
        .join("harmonica");
    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("无法创建口琴曲库目录：{error}"))?;
    Ok(directory.join("library.json"))
}

fn read_library_file(path: &Path) -> Result<Vec<LibraryEntry>, String> {
    let content =
        std::fs::read_to_string(path).map_err(|error| format!("无法读取口琴曲库索引：{error}"))?;
    serde_json::from_str(&content).map_err(|error| format!("口琴曲库索引格式无效：{error}"))
}

fn save_library_file(path: &Path, entries: &[LibraryEntry]) -> Result<(), String> {
    let temporary = path.with_file_name(format!("library-{}.tmp", Uuid::new_v4()));
    let content = serde_json::to_vec_pretty(entries)
        .map_err(|error| format!("无法编码口琴曲库索引：{error}"))?;
    std::fs::write(&temporary, content)
        .map_err(|error| format!("无法保存口琴曲库索引：{error}"))?;

    if let Err(error) = std::fs::rename(&temporary, path) {
        let _ = std::fs::remove_file(&temporary);
        return Err(format!("无法更新口琴曲库索引：{error}"));
    }
    Ok(())
}

fn load_library_entries(app: &AppHandle) -> Result<(PathBuf, Vec<LibraryEntry>), String> {
    let index_path = library_index_path(app)?;
    if index_path.is_file() {
        return Ok((index_path.clone(), read_library_file(&index_path)?));
    }

    let entries = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .map(|path| path.join("HarmonicaScript").join("library.json"))
        .filter(|path| path.is_file())
        .map(|path| read_library_file(&path))
        .transpose()?
        .unwrap_or_default();

    if !entries.is_empty() {
        save_library_file(&index_path, &entries)?;
    }
    Ok((index_path, entries))
}

fn path_key(path: &str) -> String {
    path.to_lowercase()
}

fn library_song(entry: LibraryEntry) -> LibrarySong {
    let path = PathBuf::from(&entry.path);
    LibrarySong {
        name: path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(&entry.path)
            .to_string(),
        is_available: path.is_file(),
        path: entry.path,
        last_opened_utc: entry.last_opened_utc,
    }
}

fn normalize_library_entries(entries: Vec<LibraryEntry>) -> Vec<LibraryEntry> {
    let mut seen = HashSet::new();
    entries
        .into_iter()
        .filter(|entry| !entry.path.trim().is_empty() && seen.insert(path_key(&entry.path)))
        .take(MAX_LIBRARY_ITEMS)
        .collect()
}

fn register_library_paths(app: &AppHandle, paths: &[String]) -> Result<Vec<LibrarySong>, String> {
    let (index_path, current) = load_library_entries(app)?;
    let mut entries = normalize_library_entries(current);
    let mut accepted = Vec::new();

    for raw_path in paths.iter().take(MAX_FOLDER_SCAN_ITEMS) {
        let source = PathBuf::from(raw_path);
        validate_midi_path(&source)?;
        let path = std::fs::canonicalize(&source)
            .map_err(|error| format!("无法规范化 MIDI 路径：{error}"))?
            .to_string_lossy()
            .into_owned();
        let key = path_key(&path);
        let last_opened_utc = Value::from(
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
        );
        let entry = LibraryEntry {
            path: path.clone(),
            last_opened_utc,
        };
        if let Some(index) = entries.iter().position(|item| path_key(&item.path) == key) {
            entries.remove(index);
        }
        entries.insert(0, entry);
        accepted.push(path);
    }

    entries = normalize_library_entries(entries);
    save_library_file(&index_path, &entries)?;
    let accepted_keys: HashSet<String> = accepted.iter().map(|path| path_key(path)).collect();
    Ok(entries
        .into_iter()
        .filter(|entry| accepted_keys.contains(&path_key(&entry.path)))
        .map(library_song)
        .collect())
}

fn collect_midi_files(directory: &Path, depth: usize, files: &mut Vec<String>) {
    if depth > MAX_SCAN_DEPTH || files.len() >= MAX_FOLDER_SCAN_ITEMS {
        return;
    }

    let Ok(entries) = std::fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        if files.len() >= MAX_FOLDER_SCAN_ITEMS {
            return;
        }
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            collect_midi_files(&path, depth + 1, files);
        } else if file_type.is_file()
            && matches!(
                path.extension()
                    .and_then(|extension| extension.to_str())
                    .map(str::to_ascii_lowercase)
                    .as_deref(),
                Some("mid" | "midi")
            )
        {
            if validate_midi_path(&path).is_ok() {
                files.push(path.to_string_lossy().into_owned());
            }
        }
    }
}

#[cfg(windows)]
fn run_cli(app: &AppHandle, args: &[OsString]) -> Result<std::process::Output, String> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let executable = engine_path(app)?;
    let working_directory = executable
        .parent()
        .ok_or_else(|| "口琴引擎路径无效。".to_string())?;

    std::process::Command::new(&executable)
        .args(args)
        .current_dir(working_directory)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|error| format!("启动口琴引擎失败：{error}"))
}

#[cfg(not(windows))]
fn run_cli(_app: &AppHandle, _args: &[OsString]) -> Result<std::process::Output, String> {
    Err("口琴引擎目前仅支持 Windows。".to_string())
}

fn ensure_cli_success(output: &std::process::Output) -> Result<&[u8], String> {
    if output.status.success() {
        return Ok(&output.stdout);
    }

    let detail = String::from_utf8_lossy(&output.stderr);
    let detail = detail.trim();
    let detail: String = detail.chars().take(1200).collect();
    if detail.is_empty() {
        return Err(format!("口琴引擎执行失败（{}）。", output.status));
    }

    Err(format!("口琴引擎执行失败：{detail}"))
}

fn prepare_score(
    app: &AppHandle,
    midi_path: &Path,
    options: &HarmonicaOptions,
) -> Result<ConversionResult, String> {
    validate_midi_path(midi_path)?;
    validate_options(options)?;

    let mut report_args = vec![
        OsString::from("convert"),
        midi_path.as_os_str().to_os_string(),
        OsString::from("--json"),
    ];
    append_conversion_options(&mut report_args, options);
    let output = run_cli(app, &report_args)?;
    let report = serde_json::from_slice(ensure_cli_success(&output)?)
        .map_err(|error| format!("无法读取口琴转换报告：{error}"))?;

    let notation_path = cache_directory(app)?.join(format!("notation-{}.hsq", Uuid::new_v4()));
    let mut export_args = vec![
        OsString::from("export"),
        midi_path.as_os_str().to_os_string(),
        OsString::from("--target"),
        OsString::from("jianpu-hsq"),
        OsString::from("--out"),
        notation_path.as_os_str().to_os_string(),
    ];
    append_conversion_options(&mut export_args, options);
    let export_result = run_cli(app, &export_args).and_then(|output| {
        ensure_cli_success(&output)?;
        std::fs::read_to_string(&notation_path)
            .map_err(|error| format!("无法读取生成的简谱：{error}"))
    });
    let _ = std::fs::remove_file(&notation_path);

    Ok(ConversionResult {
        report,
        notation: export_result?,
    })
}

#[tauri::command]
pub async fn harmonica_library_list(app: AppHandle) -> Result<Vec<LibrarySong>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (_, entries) = load_library_entries(&app)?;
        Ok(normalize_library_entries(entries)
            .into_iter()
            .map(library_song)
            .collect())
    })
    .await
    .map_err(|error| format!("读取口琴曲库任务中断：{error}"))?
}

#[tauri::command]
pub async fn harmonica_library_add_paths(
    paths: Vec<String>,
    app: AppHandle,
) -> Result<Vec<LibrarySong>, String> {
    tauri::async_runtime::spawn_blocking(move || register_library_paths(&app, &paths))
        .await
        .map_err(|error| format!("添加 MIDI 曲目任务中断：{error}"))?
}

#[tauri::command]
pub async fn harmonica_library_add_folder(
    folder_path: String,
    app: AppHandle,
) -> Result<u32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let folder = PathBuf::from(folder_path);
        if !folder.is_dir() {
            return Err("请选择有效的曲库文件夹。".to_string());
        }

        let mut files = Vec::new();
        collect_midi_files(&folder, 0, &mut files);
        if files.is_empty() {
            return Ok(0);
        }
        let added = register_library_paths(&app, &files)?;
        Ok(added.len() as u32)
    })
    .await
    .map_err(|error| format!("扫描曲库任务中断：{error}"))?
}

#[tauri::command]
pub async fn harmonica_library_remove(path: String, app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (index_path, entries) = load_library_entries(&app)?;
        let key = path_key(&path);
        let entries: Vec<LibraryEntry> = entries
            .into_iter()
            .filter(|entry| path_key(&entry.path) != key)
            .collect();
        save_library_file(&index_path, &entries)
    })
    .await
    .map_err(|error| format!("移除曲库索引任务中断：{error}"))?
}

#[tauri::command]
pub async fn harmonica_convert(
    midi_path: String,
    options: HarmonicaOptions,
    app: AppHandle,
) -> Result<ConversionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        prepare_score(&app, Path::new(&midi_path), &options)
    })
    .await
    .map_err(|error| format!("口琴转换任务中断：{error}"))?
}

#[tauri::command]
pub async fn harmonica_export(
    midi_path: String,
    output_path: String,
    target: String,
    options: HarmonicaOptions,
    app: AppHandle,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let midi_path = PathBuf::from(midi_path);
        let output_path = PathBuf::from(output_path);
        validate_midi_path(&midi_path)?;
        validate_options(&options)?;

        let extension = match target.as_str() {
            "jianpu-hsq" => ".hsq",
            "hscore-json" => ".hscore.json",
            "hscore-csv" => ".hscore.csv",
            _ => return Err("该导出格式未开放。".to_string()),
        };
        if !output_path
            .to_string_lossy()
            .to_ascii_lowercase()
            .ends_with(extension)
        {
            return Err(format!("导出文件需使用 {extension} 扩展名。"));
        }

        let mut args = vec![
            OsString::from("export"),
            midi_path.as_os_str().to_os_string(),
            OsString::from("--target"),
            OsString::from(target),
            OsString::from("--out"),
            output_path.as_os_str().to_os_string(),
        ];
        append_conversion_options(&mut args, &options);
        let output = run_cli(&app, &args)?;
        ensure_cli_success(&output)?;
        Ok(())
    })
    .await
    .map_err(|error| format!("导出任务中断：{error}"))?
}

#[tauri::command]
pub async fn harmonica_render_audition(
    midi_path: String,
    options: HarmonicaOptions,
    app: AppHandle,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let midi_path = PathBuf::from(midi_path);
        validate_midi_path(&midi_path)?;
        validate_options(&options)?;
        if options.reduction != "Highest" {
            return Err(
                "当前试听引擎使用最高音复音策略；请切换为“保留最高音”以保持试听与报告一致。"
                    .to_string(),
            );
        }

        let output_path =
            cache_directory(&app)?.join(format!("{PREVIEW_PREFIX}{}.wav", Uuid::new_v4()));
        let mut args = vec![
            OsString::from("audition"),
            midi_path.as_os_str().to_os_string(),
            OsString::from("--out"),
            output_path.as_os_str().to_os_string(),
        ];
        args.extend([
            OsString::from("--speed"),
            OsString::from(options.speed.to_string()),
            OsString::from("--timing"),
            OsString::from(options.timing_profile),
        ]);
        if let Some(transpose) = options.transpose {
            args.push(OsString::from("--transpose"));
            args.push(OsString::from(transpose.to_string()));
        }

        let output = run_cli(&app, &args)?;
        ensure_cli_success(&output)?;
        Ok(output_path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|error| format!("试听音频生成任务中断：{error}"))?
}

#[tauri::command]
pub async fn harmonica_profile_dump(
    timing_profile: String,
    app: AppHandle,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !matches!(timing_profile.as_str(), "df.reference" | "df.conservative") {
            return Err("请选择有效的时序方案。".to_string());
        }
        let args = [
            OsString::from("profile"),
            OsString::from("dump"),
            OsString::from("--effective"),
            OsString::from("--timing"),
            OsString::from(timing_profile),
        ];
        let output = run_cli(&app, &args)?;
        let content = String::from_utf8_lossy(ensure_cli_success(&output)?).to_string();
        Ok(content.chars().take(24_000).collect())
    })
    .await
    .map_err(|error| format!("读取口琴配置任务中断：{error}"))?
}

#[tauri::command]
pub async fn harmonica_simulate(
    midi_path: String,
    options: HarmonicaOptions,
    app: AppHandle,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let midi_path = PathBuf::from(midi_path);
        validate_midi_path(&midi_path)?;
        validate_options(&options)?;
        if options.reduction != "Highest" {
            return Err(
                "指法预演当前使用最高音复音策略；请切换为“保留最高音”以保持内容一致。".to_string(),
            );
        }

        let mut args = vec![
            OsString::from("simulate"),
            midi_path.as_os_str().to_os_string(),
        ];
        args.extend([
            OsString::from("--speed"),
            OsString::from(options.speed.to_string()),
            OsString::from("--timing"),
            OsString::from(options.timing_profile),
        ]);
        if let Some(transpose) = options.transpose {
            args.push(OsString::from("--transpose"));
            args.push(OsString::from(transpose.to_string()));
        }
        let output = run_cli(&app, &args)?;
        let content = String::from_utf8_lossy(ensure_cli_success(&output)?).to_string();
        Ok(content.chars().take(24_000).collect())
    })
    .await
    .map_err(|error| format!("指法预演任务中断：{error}"))?
}

pub fn cleanup_previews(app: &AppHandle) {
    let Ok(directory) = app
        .path()
        .app_cache_dir()
        .map(|path| path.join("harmonica"))
    else {
        return;
    };
    let Ok(entries) = std::fs::read_dir(directory) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let is_preview = path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with(PREVIEW_PREFIX));
        let is_wav = path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("wav"));

        if is_preview && is_wav {
            let _ = std::fs::remove_file(path);
        }
    }
}

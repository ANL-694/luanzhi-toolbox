//! 社区工具板块：从 GitCode 仓库读取、下载、安装和启动社区工具。
//!
//! 仓库：https://gitcode.com/MuLiuSaMa/NexBox-Tools （独立社区工具仓库，不随主工程提交）
//! 目录约定：plugins/{分类}/{工具id}/{plugin.json|*.zip|icon}

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::sync::{Arc, Mutex as StdMutex, OnceLock};
use std::time::{Duration, Instant};
use futures_util::future::join_all;
use tokio::sync::Semaphore;
use tauri::{Emitter, Manager};
use tauri_plugin_store::StoreExt;

/// 读取社区工具列表时的最大并发请求数（GitCode 有 50/min 限流，宁可稍慢也不要触发 429）
const MAX_CONCURRENT: usize = 12;

// ============================== 配置常量 ==============================

const OWNER: &str = "MuLiuSaMa";
const REPO: &str = "NexBox-Tools";
const PLUGINS_PATH: &str = "plugins";
const API_BASE: &str = "https://api.gitcode.com/api/v5";
const RAW_BASE: &str = "https://gitcode.com/MuLiuSaMa/NexBox-Tools/-/raw/main";

/// Public repository reads work without a PAT. Never hardcode a real GitCode token here.
const TOOL_API_PAT: &str = "";

// ============================== 数据模型 ==============================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommunityTool {
    pub id: String,
    pub name: String,
    pub version: Option<String>,
    pub description: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub author: Option<String>,
    pub publisher: Option<String>,
    pub homepage: Option<String>,
    pub submitted_at: Option<String>,
    pub launch_target: Option<String>,
    pub file: Option<String>,
    pub icon: Option<String>,
    pub download_url: Option<String>,
    pub download_filter: Option<String>,
    pub repo_path: String,
    /// not_installed | installed | update_available
    pub install_status: String,
    pub icon_url: Option<String>,
}

// ============================== 缓存 ==============================

static CACHE: OnceLock<StdMutex<Option<CacheEntry>>> = OnceLock::new();
struct CacheEntry {
    time: Instant,
    tools: Vec<CommunityTool>,
}
const CACHE_DURATION: Duration = Duration::from_secs(600);

fn cache_lock() -> &'static StdMutex<Option<CacheEntry>> {
    CACHE.get_or_init(|| StdMutex::new(None))
}

fn read_cache() -> Option<Vec<CommunityTool>> {
    let guard = cache_lock().lock().unwrap();
    match guard.as_ref() {
        Some(e) if e.time.elapsed() < CACHE_DURATION => Some(e.tools.clone()),
        _ => None,
    }
}

fn write_cache(tools: Vec<CommunityTool>) {
    let mut guard = cache_lock().lock().unwrap();
    *guard = Some(CacheEntry {
        time: Instant::now(),
        tools,
    });
}

#[tauri::command]
pub fn invalidate_community_cache() {
    let mut guard = cache_lock().lock().unwrap();
    *guard = None;
}

/// 磁盘缓存路径：应用数据目录下的 community_tools_cache.json
fn disk_cache_path(app: &tauri::AppHandle) -> PathBuf {
    app.path().app_data_dir().unwrap_or_default().join("community_tools_cache.json")
}

/// 将上次成功拉取的工具列表持久化到磁盘，供限流/离线时优雅降级
fn write_disk_cache(app: &tauri::AppHandle, tools: &[CommunityTool]) {
    if let Ok(s) = serde_json::to_string(tools) {
        let _ = std::fs::write(disk_cache_path(app), s);
    }
}

/// 读取磁盘缓存；仅当内容非空才视为有效
fn read_disk_cache(app: &tauri::AppHandle) -> Option<Vec<CommunityTool>> {
    let path = disk_cache_path(app);
    let content = std::fs::read_to_string(path).ok()?;
    let tools: Vec<CommunityTool> = serde_json::from_str(&content).ok()?;
    if tools.is_empty() {
        return None;
    }
    Some(tools)
}

// ============================== 工具函数 ==============================

fn tools_root() -> Option<PathBuf> {
    download_tools_dir()
}

/// 安装进度事件：message 为文案，percent 为可选百分比（None 表示未知阶段）。
fn emit_install_progress(app: &tauri::AppHandle, message: &str, percent: Option<u32>) {
    let _ = app.emit(
        "community-install-progress",
        serde_json::json!({ "message": message, "percent": percent }),
    );
}

/// 检查「下载位置」根目录是否存在该工具的压缩包（文件名 {分类}-{id}.{ext}）
fn tool_archive_path(category: &str, id: &str) -> Option<PathBuf> {
    let prefix = format!("{}-{}", safe_segment(category), safe_segment(id));
    tools_root().and_then(|root| {
        std::fs::read_dir(&root)
            .ok()
            .and_then(|rd| {
                rd.flatten().find(|e| {
                    e.file_type().map(|t| t.is_file()).unwrap_or(false)
                        && e.file_name()
                            .to_string_lossy()
                            .to_lowercase()
                            .starts_with(&format!("{prefix}."))
                })
            })
            .map(|e| e.path())
    })
}

/// 对仓库相对路径的每一段做 URL 编码（支持中文目录名/文件名）
fn encode_path_segments(path: &str) -> String {
    path.split('/')
        .map(|s| urlencoding::encode(s).into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

/// 拼接 API URL：仅当存在 token 时才附加 access_token 查询参数（公共仓库读取无需认证）
fn api_url(path: &str, token: &str, query: &[(&str, &str)]) -> String {
    let mut url = format!("{API_BASE}/{path}");
    let mut pairs: Vec<String> = Vec::new();
    if !token.is_empty() {
        pairs.push(format!("access_token={}", urlencoding::encode(token)));
    }
    for (k, v) in query {
        pairs.push(format!("{}={}", k, urlencoding::encode(v)));
    }
    if !pairs.is_empty() {
        url.push('?');
        url.push_str(&pairs.join("&"));
    }
    url
}

fn authed_client(_token: &str) -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent("Luanzhi-Community")
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
    // 调用方使用 get().header("Authorization", ...) 附加 Bearer，见 api_get 等
}

/// 429 限流重试上限
const RATE_LIMIT_MAX_RETRY: u32 = 3;

/// 统一发送 GitCode 请求：遇 429 按 Retry-After / X-RateLimit-Reset 等待后重试
async fn send_with_retry(
    token: &str,
    build: impl Fn(&reqwest::Client) -> reqwest::RequestBuilder,
) -> Result<reqwest::Response, String> {
    for attempt in 0..RATE_LIMIT_MAX_RETRY {
        let client = authed_client(token);
        let mut req = build(&client);
        if !token.is_empty() {
            req = req.header("Authorization", format!("Bearer {token}"));
        }
        let resp = req.send().await.map_err(|e| format!("请求 GitCode 失败: {e}"))?;
        if resp.status().as_u16() == 429 {
            let wait = resp_retry_seconds(&resp);
            if attempt == RATE_LIMIT_MAX_RETRY - 1 {
                return Err("GitCode 接口限流(429)，请稍后再试".to_string());
            }
            // 加入随机抖动（±20%），避免并发线程同时醒来集中重试再次触发 429
            use rand::Rng;
            let wait = ((wait as f32) * (0.8 + rand::thread_rng().gen::<f32>() * 0.4))
                .round()
                .max(1.0) as u64;
            tokio::time::sleep(Duration::from_secs(wait)).await;
            continue;
        }
        return Ok(resp);
    }
    Err("请求失败".to_string())
}

/// 从响应头读取限流等待秒数（Retry-After 优先，其次 X-RateLimit-Reset 剩余秒数）
fn resp_retry_seconds(resp: &reqwest::Response) -> u64 {
    if let Some(v) = resp.headers().get("Retry-After").and_then(|v| v.to_str().ok()) {
        if let Ok(s) = v.parse::<u64>() {
            return s.clamp(1, 60);
        }
    }
    if let Some(v) = resp.headers().get("X-RateLimit-Reset").and_then(|v| v.to_str().ok()) {
        if let Ok(reset) = v.parse::<i64>() {
            let now = chrono::Utc::now().timestamp();
            let remain = reset - now;
            if remain > 0 {
                return (remain as u64).min(60);
            }
        }
    }
    15
}

async fn api_get(token: &str, path: &str, query: &[(&str, &str)]) -> Result<serde_json::Value, String> {
    let url = api_url(path, token, query);
    let resp = send_with_retry(token, |client| client.get(&url)).await?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if status.is_success() {
        serde_json::from_str(&text).map_err(|_| text)
    } else {
        if text.len() > 300 {
            Err(format!("GitCode HTTP {} : {}...", status.as_u16(), &text[..300]))
        } else {
            Err(format!("GitCode HTTP {} : {}", status.as_u16(), text))
        }
    }
}

// ============================== 配置持久化（settings.json，与 hotkey.rs 一致） ==============================

fn save_settings_value(app: &tauri::AppHandle, key: &str, value: serde_json::Value) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    let path = dir.join("settings.json");
    let mut json: serde_json::Value = std::fs::read_to_string(&path)
        .ok()
        .and_then(|c| serde_json::from_str(&c).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    if let Some(obj) = json.as_object_mut() {
        obj.insert(key.to_string(), value.clone());
    }
    if let Ok(content) = serde_json::to_string_pretty(&json) {
        let _ = std::fs::write(&path, content);
    }
    // `settings.json` 同时被前端 @tauri-apps/plugin-store 以「整份内存缓存」的方式读写：
    // 任意一次 store.set()/store.save()（含 100ms 自动保存）都会把该实例的整份缓存写回磁盘。
    // 如果这里只直接写文件、不同步插件内存缓存，下一次前端保存其它设置时就会用旧缓存把
    // 这个键抹掉（社区工具下载位置就曾因此表现为“改完重启又回到默认下载目录”）。
    // 同步更新插件内存中的同一个 store 实例，保证后续整文件写回不会丢失该键。
    if let Ok(settings) = app.store("settings.json") {
        settings.set(key, value);
    }
}

fn read_settings_value(app: &tauri::AppHandle, key: &str) -> Option<serde_json::Value> {
    let dir = app.path().app_data_dir().ok()?;
    let path = dir.join("settings.json");
    let content = std::fs::read_to_string(path).ok()?;
    let json: serde_json::Value = serde_json::from_str(&content).ok()?;
    json.get(key).cloned()
}

// ============================== 读取社区工具列表 ==============================

/// contents 目录条目
#[derive(Debug, Deserialize)]
struct ContentEntry {
    #[serde(rename = "type")]
    kind: String,
    name: String,
    path: String,
    sha: Option<String>,
}

fn parse_content_entries(v: &serde_json::Value) -> Vec<ContentEntry> {
    let mut out = Vec::new();
    if let Some(arr) = v.as_array() {
        for item in arr {
            let kind = item.get("type").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let name = item.get("name").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let path = item.get("path").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let sha = item.get("sha").and_then(|x| x.as_str()).map(str::to_string);
            out.push(ContentEntry { kind, name, path, sha });
        }
    }
    out
}

/// 通过 contents 单文件接口获取 base64 content（带 429 限流重试）
async fn fetch_plugin_json(encoded_path: &str, token: &str) -> Option<String> {
    let v = api_get(
        token,
        &format!("repos/{OWNER}/{REPO}/contents/{encoded_path}"),
        &[],
    )
    .await
    .ok()?;
    let content = v.get("content")?.as_str()?;
    let cleaned: String = content.chars().filter(|c| !c.is_whitespace()).collect();
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD.decode(&cleaned).ok()?;
    Some(String::from_utf8(bytes).ok()?)
}

/// 读取单个工具目录：列目录拿 sha 映射（图标 blob 直链用）+ 下载 plugin.json → 解析
async fn fetch_one_tool(
    token: &str,
    cat_name: &str,
    tool_path: &str,
    tool_name: &str,
    sem: &Arc<Semaphore>,
) -> Option<CommunityTool> {
    let _permit = sem.acquire().await.ok()?;
    let tool_seg = encode_path_segments(tool_path);
    // 列工具目录拿 full path -> sha 映射（含图标），并确认存在 plugin.json
    let tool_list = api_get(token, &format!("repos/{OWNER}/{REPO}/contents/{tool_seg}"), &[]).await.ok()?;
    let entries = parse_content_entries(&tool_list);
    if !entries.iter().any(|e| e.name.eq_ignore_ascii_case("plugin.json")) {
        return None;
    }
    let sha_map: HashMap<String, String> = entries
        .iter()
        .filter_map(|e| e.sha.clone().map(|s| (e.path.clone(), s)))
        .collect();
    let plugin_path = format!("{}/plugin.json", tool_seg);
    let json = fetch_plugin_json(&plugin_path, token).await?;
    // cat.name 是纯分类目录名（不含 plugins/ 前缀），避免 repo_path 重复
    parse_plugin_json(&json, cat_name, tool_name, &sha_map)
}

/// 通过 raw blob 直链拉取文件文本（raw 域不占 GitCode API 限流配额）
async fn fetch_raw_blob(sha: &str, file_name: &str) -> Option<String> {
    let url = format!(
        "https://raw.gitcode.com/{OWNER}/{REPO}/blobs/{}/{}",
        sha,
        urlencoding::encode(file_name)
    );
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent("Luanzhi-Community")
        .build()
        .ok()?;
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.text().await.ok()
}

/// 拉取整棵 plugins 目录树（带分页），返回 (path, type, sha)。
/// GitCode 树接口默认每页 20，此前「截断约 20 条」正是因此；设 per_page=100 并翻页拿全量。
async fn fetch_tree_entries(token: &str) -> Result<Vec<(String, String, String)>, String> {
    let mut entries: Vec<(String, String, String)> = Vec::new();
    let prefix = format!("{PLUGINS_PATH}/");
    for page in 1..=10u32 {
        let v = api_get(
            token,
            &format!("repos/{OWNER}/{REPO}/git/trees/main"),
            &[("recursive", "1"), ("per_page", "100"), ("page", &page.to_string())],
        )
        .await?;
        let tree = v.get("tree").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        let cur: Vec<(String, String, String)> = tree
            .into_iter()
            .filter_map(|item| {
                let p = item.get("path").and_then(|x| x.as_str())?;
                if !p.starts_with(&prefix) {
                    return None;
                }
                let t = item.get("type").and_then(|x| x.as_str()).unwrap_or("");
                let s = item.get("sha").and_then(|x| x.as_str()).unwrap_or("");
                Some((p.to_string(), t.to_string(), s.to_string()))
            })
            .collect();
        let n = cur.len();
        entries.extend(cur);
        // 未取满一页说明没有更多内容，停止翻页
        if n < 100 {
            break;
        }
    }
    Ok(entries)
}

/// 树驱动构建：从一次目录树请求枚举全部工具，再经 raw blob 直链读 plugin.json。
/// 相比旧版「contents 逐层遍历」（1 根 + N 分类 + 2×M 工具），API 调用数骤降至 1 次，彻底规避 429 限流。
async fn build_tools_from_tree(
    token: &str,
    sem: &Arc<Semaphore>,
) -> Result<Vec<CommunityTool>, String> {
    let entries = fetch_tree_entries(token).await?;
    let prefix = format!("{PLUGINS_PATH}/");

    struct ToolCtx {
        plugin_sha: String,
        icon_sha_map: HashMap<String, String>,
    }
    let mut tool_map: std::collections::BTreeMap<String, (String, String, ToolCtx)> =
        std::collections::BTreeMap::new();

    for (path, kind, sha) in &entries {
        let rel = path.strip_prefix(&prefix).unwrap_or("");
        let mut segs = rel.split('/');
        let (cat, tool) = match (segs.next(), segs.next()) {
            (Some(c), Some(t)) if !c.is_empty() && !t.is_empty() => (c.to_string(), t.to_string()),
            _ => continue, // 根、分类目录
        };
        let key = format!("{cat}/{tool}");
        let ctx_entry = tool_map
            .entry(key)
            .or_insert_with(|| (cat.clone(), tool.clone(), ToolCtx { plugin_sha: String::new(), icon_sha_map: HashMap::new() }));
        let ctx = &mut ctx_entry.2;
        if *kind == "blob" {
            if rel.ends_with("/plugin.json") {
                ctx.plugin_sha = sha.clone();
            } else if !sha.is_empty() {
                ctx.icon_sha_map.insert(path.clone(), sha.clone());
            }
        }
    }

    let plan: Vec<(String, String, String, HashMap<String, String>)> = tool_map
        .into_iter()
        .filter(|(_, (_, _, c))| !c.plugin_sha.is_empty())
        .map(|(_, (cat, tool, c))| (cat, tool, c.plugin_sha, c.icon_sha_map))
        .collect();

    if plan.is_empty() {
        return Err("树请求未解析到任何工具".to_string());
    }

    let results = join_all(plan.into_iter().map(|(cat, tool, plugin_sha, sha_map)| {
        let sem = sem.clone();
        async move {
            let _permit = sem.acquire().await.ok()?;
            let json = fetch_raw_blob(&plugin_sha, "plugin.json").await?;
            parse_plugin_json(&json, &cat, &tool, &sha_map)
        }
    }))
    .await;

    Ok(results.into_iter().flatten().collect())
}

/// 加载社区工具：优先「单次树请求 + raw 直链读 plugin.json」，失败时回退到 contents 逐层遍历。
async fn load_tools_inner() -> Result<Vec<CommunityTool>, String> {
    let token = TOOL_API_PAT;
    let sem = Arc::new(Semaphore::new(MAX_CONCURRENT));

    if let Ok(tools) = build_tools_from_tree(token, &sem).await {
        if !tools.is_empty() {
            return Ok(tools);
        }
    }

    // 回退：contents 逐层遍历（保留旧路径作为安全网）
    // 根目录：plugins 下的分类
    let root_seg = encode_path_segments(PLUGINS_PATH);
    let root = api_get(token, &format!("repos/{OWNER}/{REPO}/contents/{root_seg}"), &[])
        .await
        .map_err(|e| format!("无法读取社区插件目录：{e}"))?;
    let cats: Vec<ContentEntry> = parse_content_entries(&root)
        .into_iter()
        .filter(|c| c.kind == "dir")
        .collect();

    // 各分类目录并发展开为工具目录
    let cat_results = join_all(cats.iter().map(|cat| {
        let sem = sem.clone();
        let token = token.to_string();
        let cat_name = cat.name.clone();
        async move {
            let _permit = sem.acquire().await.ok()?;
            let cat_seg = encode_path_segments(&cat.path);
            let cat_list = api_get(&token, &format!("repos/{OWNER}/{REPO}/contents/{cat_seg}"), &[]).await.ok()?;
            let tool_dirs: Vec<ContentEntry> = parse_content_entries(&cat_list)
                .into_iter()
                .filter(|e| e.kind == "dir")
                .collect();
            Some((cat_name, tool_dirs))
        }
    }))
    .await;

    // 对所有 (分类, 工具) 并发拉详情
    let plan: Vec<(String, ContentEntry)> = cat_results
        .into_iter()
        .flatten()
        .flat_map(|(cat, dirs)| dirs.into_iter().map(move |d| (cat.clone(), d)))
        .collect();
    let results = join_all(plan.iter().map(|(cat_name, te)| {
        let sem = sem.clone();
        let token = token.to_string();
        let cat_name = cat_name.clone();
        let te_path = te.path.clone();
        let te_name = te.name.clone();
        async move { fetch_one_tool(&token, &cat_name, &te_path, &te_name, &sem).await }
    }))
    .await;

    Ok(results.into_iter().flatten().collect())
}

fn parse_plugin_json(
    json: &str,
    category: &str,
    fallback_name: &str,
    sha_map: &HashMap<String, String>,
) -> Option<CommunityTool> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let id = v.get("id").and_then(|x| x.as_str()).map(str::to_string).unwrap_or_else(|| fallback_name.to_string());
    let name = v.get("name").and_then(|x| x.as_str()).map(str::to_string).unwrap_or_else(|| fallback_name.to_string());
    if id.trim().is_empty() || name.trim().is_empty() {
        return None;
    }
    let cat = v.get("category").and_then(|x| x.as_str()).map(str::to_string).unwrap_or_else(|| category.to_string());
    let tags: Vec<String> = v
        .get("tags")
        .and_then(|x| x.as_array())
        .map(|arr| arr.iter().filter_map(|t| t.as_str().map(str::to_string)).collect())
        .unwrap_or_default();

    let file = v.get("file").and_then(|x| x.as_str()).map(str::to_string);
    let icon = v.get("icon").and_then(|x| x.as_str()).map(str::to_string);

    let repo_path = format!("{PLUGINS_PATH}/{category}/{}", fallback_name);
    // 图标优先用 GitCode blob 直链（需文件 sha），无 sha 时回退到 raw 分支链接
    let icon_url = icon.as_ref().map(|ic| {
        let full = format!("{repo_path}/{ic}");
        match sha_map.get(&full) {
            Some(sha) => format!(
                "https://raw.gitcode.com/{OWNER}/{REPO}/blobs/{}/{}",
                sha,
                urlencoding::encode(ic)
            ),
            None => format!("{RAW_BASE}/{}", encode_path_segments(&full)),
        }
    });

    let install_status = if tool_archive_path(&cat, &id).is_some() {
        "installed".to_string()
    } else {
        "not_installed".to_string()
    };

    Some(CommunityTool {
        id,
        name,
        version: v.get("version").and_then(|x| x.as_str()).map(str::to_string),
        description: v.get("description").and_then(|x| x.as_str()).map(str::to_string),
        category: if cat.trim().is_empty() { category.to_string() } else { cat },
        tags,
        author: v.get("author").and_then(|x| x.as_str()).map(str::to_string),
        publisher: v.get("publisher").and_then(|x| x.as_str()).map(str::to_string),
        homepage: v.get("homepage").and_then(|x| x.as_str()).map(str::to_string),
        submitted_at: v.get("submittedAt").and_then(|x| x.as_str()).map(str::to_string),
        launch_target: v.get("launchTarget").and_then(|x| x.as_str()).map(str::to_string),
        file,
        icon,
        download_url: v.get("downloadUrl").and_then(|x| x.as_str()).map(str::to_string),
        download_filter: v.get("downloadFilter").and_then(|x| x.as_str()).map(str::to_string),
        repo_path,
        install_status,
        icon_url,
    })
}

#[tauri::command]
pub async fn get_community_tools(app: tauri::AppHandle) -> Result<Vec<CommunityTool>, String> {
    if let Some(cached) = read_cache() {
        return Ok(cached);
    }
    match load_tools_inner().await {
        Ok(tools) => {
            write_cache(tools.clone());
            write_disk_cache(&app, &tools);
            Ok(tools)
        }
        Err(e) => {
            // API 失败（尤其 429）时回退磁盘缓存，避免直接报空列表/红字错误
            if let Some(cached) = read_disk_cache(&app) {
                return Ok(cached);
            }
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn get_community_categories(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let tools = get_community_tools(app).await?;
    let mut cats: Vec<String> = tools
        .iter()
        .map(|t| t.category.clone())
        .collect::<std::collections::HashSet<_>>()
        .into_iter()
        .collect();
    cats.sort();
    Ok(cats)
}

#[tauri::command]
pub async fn search_community_tools(query: String, app: tauri::AppHandle) -> Result<Vec<CommunityTool>, String> {
    let tools = get_community_tools(app).await?;
    let q = query.trim().to_lowercase();
    Ok(tools
        .into_iter()
        .filter(|t| {
            t.name.to_lowercase().contains(&q)
                || t.description.as_deref().unwrap_or("").to_lowercase().contains(&q)
                || t.tags.iter().any(|tag| tag.to_lowercase().contains(&q))
                || t.category.to_lowercase().contains(&q)
        })
        .collect())
}

#[tauri::command]
pub fn get_community_install_status(category: String, id: String) -> bool {
    tool_archive_path(&category, &id).is_some()
}

// ============================== 下载 / 安装 / 启动 ==============================

/// 社区工具下载根目录（可在设置/页面上修改，默认「下载 / Luanzhi / 社区工具」）
static DOWNLOAD_DIR: OnceLock<StdMutex<Option<PathBuf>>> = OnceLock::new();

fn download_dir_lock() -> &'static StdMutex<Option<PathBuf>> {
    DOWNLOAD_DIR.get_or_init(|| StdMutex::new(None))
}

fn default_download_dir() -> Option<PathBuf> {
    let mut path = dirs::download_dir()?;
    path.push("Luanzhi");
    path.push("社区工具");
    Some(path)
}

/// 应用启动时从 settings 载入用户配置的下载位置（无则不覆盖默认）
pub fn init_community_download_dir(app: &tauri::AppHandle) {
    if let Some(serde_json::Value::String(s)) = read_settings_value(app, "community_download_dir") {
        if !s.trim().is_empty() && PathBuf::from(&s).is_absolute() {
            *download_dir_lock().lock().unwrap() = Some(PathBuf::from(s));
        }
    }
}

/// 仅计算下载根目录，**不创建目录**（读取安装状态/打开压缩包时不能凭空造出空文件夹）
fn download_tools_dir() -> Option<PathBuf> {
    match download_dir_lock().lock().unwrap().clone() {
        Some(r) if r.is_absolute() => Some(r),
        _ => default_download_dir(),
    }
}

/// 真正要写入文件前才创建下载根目录
fn ensure_download_tools_dir() -> Result<PathBuf, String> {
    let root = download_tools_dir().ok_or_else(|| "无法定位下载目录".to_string())?;
    std::fs::create_dir_all(&root).map_err(|e| format!("创建下载目录失败：{e}"))?;
    Ok(root)
}

#[tauri::command]
pub fn get_community_download_dir(app: tauri::AppHandle) -> String {
    if let Some(r) = download_dir_lock().lock().unwrap().clone() {
        if r.is_absolute() {
            return r.to_string_lossy().into_owned();
        }
    }
    if let Some(serde_json::Value::String(s)) = read_settings_value(&app, "community_download_dir") {
        if !s.trim().is_empty() {
            return s;
        }
    }
    default_download_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[tauri::command]
pub fn set_community_download_dir(app: tauri::AppHandle, dir: String) -> Result<String, String> {
    let dir = dir.trim().to_string();
    if dir.is_empty() {
        return Err("目录不能为空".to_string());
    }
    let p = PathBuf::from(&dir);
    if !p.is_absolute() {
        return Err("下载位置必须是绝对路径".to_string());
    }
    std::fs::create_dir_all(&p).map_err(|e| format!("创建目录失败：{e}"))?;
    save_settings_value(&app, "community_download_dir", serde_json::json!(dir));
    *download_dir_lock().lock().unwrap() = Some(p);
    Ok(dir)
}

#[tauri::command]
pub fn pick_community_download_dir() -> Option<String> {
    rfd::FileDialog::new()
        .set_title("选择社区工具下载位置")
        .pick_folder()
        .map(|f| f.to_string_lossy().into_owned())
}

/// 在资源管理器中定位某个文件
fn reveal_in_explorer(path: &std::path::Path) {
    let p = path.to_path_buf();
    let _ = std::thread::spawn(move || {
        let _ = std::process::Command::new("explorer").arg("/select,").arg(&p).spawn();
    });
}

/// 对仓库内相对路径，优先通过 contents 单文件接口拿到 blob sha，返回 blob 直链
/// （https://raw.gitcode.com/{owner}/{repo}/blobs/{sha}/{filename}）。
/// git pull 等工具官方使用 blob 直链下载，可绕过分支 raw 对二进制返回 HTML/404 的问题。
/// 查不到 sha 时回退到 API v5 raw 端点。
async fn resolve_gitcode_file_url(token: &str, relative_path: &str) -> String {
    let encoded = encode_path_segments(relative_path);
    let fname = relative_path.rsplit('/').next().unwrap_or("download");
    // 1) 单文件 contents 接口拿 sha
    if let Ok(v) = api_get(token, &format!("repos/{OWNER}/{REPO}/contents/{encoded}"), &[]).await {
        if let Some(sha) = v.get("sha").and_then(|x| x.as_str()) {
            if !sha.trim().is_empty() {
                return format!(
                    "https://raw.gitcode.com/{OWNER}/{REPO}/blobs/{}/{}",
                    sha,
                    urlencoding::encode(fname)
                );
            }
        }
    }
    // 2) 回退：API v5 raw 端点
    format!(
        "{}repos/{}/{}/raw/{}?ref=main",
        API_BASE,
        OWNER,
        REPO,
        encode_path_segments(relative_path)
    )
}

/// 用可下载直链（blob 优先）下载仓库文件，并按需上报下载进度
async fn download_from_raw(app: &tauri::AppHandle, relative_path: &str, dest: &PathBuf) -> Result<(), String> {
    let url = resolve_gitcode_file_url("", relative_path).await;
    let client = reqwest::Client::new();
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("下载失败：{e}"))?
        .error_for_status()
        .map_err(|e| format!("下载失败：{e}"))?;
    let total = resp.content_length().unwrap_or(0);
    use futures_util::StreamExt;
    let mut file = std::fs::File::create(dest).map_err(|e| format!("创建文件失败：{e}"))?;
    let mut stream = resp.bytes_stream();
    let mut downloaded: u64 = 0;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("下载失败：{e}"))?;
        std::io::Write::write_all(&mut file, &chunk).map_err(|e| format!("写入失败：{e}"))?;
        downloaded += chunk.len() as u64;
        let percent = if total > 0 {
            Some(((downloaded * 100) / total).min(100) as u32)
        } else {
            None
        };
        emit_install_progress(app, "下载中...", percent);
    }
    Ok(())
}

/// 清理路径片段中的非法字符，避免拼进文件名导致失败
fn safe_segment(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c => c,
        })
        .collect()
}

/// 下载到「下载位置」根目录，命名 {分类}-{id}.{ext}，保证显示位置与实际文件位置一致
fn archive_path(root: &PathBuf, category: &str, id: &str, ext: &str) -> PathBuf {
    root.join(format!("{}-{}.{}", safe_segment(category), safe_segment(id), ext))
}

fn find_launch_exe(dir: &PathBuf, launch_target: Option<&str>) -> Option<PathBuf> {
    let wanted = launch_target.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return None,
    };
    // 优先精确匹配 launch_target，其次任选一个 exe（浅层优先，避免过大 zip 深度扫描太慢）
    let mut fallback: Option<PathBuf> = None;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(exe_name) = p.file_name().and_then(|n| n.to_str()) {
                if exe_name.to_lowercase().ends_with(".exe") {
                    if fallback.is_none() {
                        fallback = Some(p.clone());
                    }
                    if let Some(w) = &wanted {
                        if exe_name.to_lowercase() == *w {
                            return Some(p);
                        }
                    }
                }
            }
        }
    }
    // 未在顶层命中时，递归搜索 launch_target 精确名
    if let Some(w) = &wanted {
        for e in walkdir::WalkDir::new(dir).into_iter().flatten() {
            if !e.file_type().is_file() {
                continue;
            }
            if e.file_name().to_string_lossy().to_lowercase() == *w {
                return Some(e.path().to_path_buf());
            }
        }
    }
    fallback
}

#[tauri::command]
pub async fn install_community_tool(
    app: tauri::AppHandle,
    category: String,
    id: String,
    file: Option<String>,
    download_url: Option<String>,
) -> Result<String, String> {
    let rel_dir = format!("{PLUGINS_PATH}/{category}/{id}");

    // 1) 若有仓库内文件 -> 从 raw 下载到「下载位置」根目录
    if let Some(f) = file.filter(|s| !s.trim().is_empty()) {
        // 只有真正要落盘时才创建下载根目录，避免浏览列表就凭空生成空文件夹
        let root = ensure_download_tools_dir()?;
        let ext = std::path::Path::new(&f)
            .extension()
            .map(|e| e.to_string_lossy().into_owned())
            .filter(|e| !e.is_empty())
            .unwrap_or_else(|| "zip".to_string());
        let dest = archive_path(&root, &category, &id, &ext);
        download_from_raw(&app, &format!("{rel_dir}/{f}"), &dest).await?;
        emit_install_progress(&app, "下载完成", Some(100));
        invalidate_community_cache();
        reveal_in_explorer(&dest);
        return Ok(dest.to_string_lossy().into_owned());
    }

    // 2) 外部下载链接
    if let Some(orig) = download_url.filter(|s| !s.trim().is_empty()) {
        let root = ensure_download_tools_dir()?;
        // 指向本项目仓库的网页 raw 链接 -> 解析相对路径，走 blob 直链下载
        let url = if let Some(rel) = parse_own_gitcode_raw(&orig) {
            resolve_gitcode_file_url("", &rel).await
        } else if let Some(rest) = orig.strip_prefix("gh:") {
            // gh:owner/repo 简化为 release 下载（此处最小实现：直接用该路径作为相对说明，实际解析留给前端或直接提示）
            format!("https://github.com/{rest}/releases/latest/download/tool.zip")
        } else {
            orig.to_string()
        };
        let ext = orig
            .split('/')
            .last()
            .filter(|s| !s.is_empty())
            .and_then(|s| std::path::Path::new(s).extension())
            .map(|e| e.to_string_lossy().into_owned())
            .filter(|e| !e.is_empty())
            .unwrap_or_else(|| "zip".to_string());
        let dest = archive_path(&root, &category, &id, &ext);
        // 普通 http 直链下载
        let client = reqwest::Client::new();
        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("下载失败：{e}"))?;
        if !resp.status().is_success() {
            return Err(format!("下载失败：HTTP {}", resp.status().as_u16()));
        }
        let total = resp.content_length().unwrap_or(0);
        use futures_util::StreamExt;
        let mut file = std::fs::File::create(&dest).map_err(|e| format!("创建文件失败：{e}"))?;
        let mut stream = resp.bytes_stream();
        let mut downloaded: u64 = 0;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| format!("下载失败：{e}"))?;
            std::io::Write::write_all(&mut file, &chunk).map_err(|e| format!("写入失败：{e}"))?;
            downloaded += chunk.len() as u64;
            let percent = if total > 0 {
                Some(((downloaded * 100) / total).min(100) as u32)
            } else {
                None
            };
            emit_install_progress(&app, "下载中...", percent);
        }
        emit_install_progress(&app, "下载完成", Some(100));
        invalidate_community_cache();
        reveal_in_explorer(&dest);
        return Ok(dest.to_string_lossy().into_owned());
    }

    Err("该工具没有提供下载源".to_string())
}

/// 将 GitCode 网页版 raw 链接（https://gitcode.com/{owner}/{repo}/-/raw/{branch}/{path}）解析为仓库相对路径。
/// 仅对指向本项目 OWNER/REPO 的链接生效；非本项目 raw 链接返回 None。
fn parse_own_gitcode_raw(url: &str) -> Option<String> {
    let prefix = format!("https://gitcode.com/{OWNER}/{REPO}/-/raw/");
    let path = url.strip_prefix(&prefix)?.split_once('/')?.1;
    Some(path.to_string())
}

/// 在「下载位置」根目录定位某工具的压缩包（文件名 {分类}-{id}.{ext}），未找到则报未下载
#[tauri::command]
pub fn open_community_zip(
    category: String,
    id: String,
    _file: Option<String>,
) -> Result<(), String> {
    let Some(root) = download_tools_dir() else { return Err("无法定位下载目录".to_string()) };
    let prefix = format!("{}-{}", safe_segment(&category), safe_segment(&id));
    let zip_path = std::fs::read_dir(&root)
        .ok()
        .and_then(|rd| {
            rd.flatten().find(|e| {
                e.file_type().map(|t| t.is_file()).unwrap_or(false)
                    && e.file_name()
                        .to_string_lossy()
                        .to_lowercase()
                        .starts_with(&format!("{prefix}."))
            })
        })
        .map(|e| e.path())
        .ok_or_else(|| "未找到已下载的压缩包".to_string())?;
    reveal_in_explorer(&zip_path);
    Ok(())
}

// 已弃用：社区工具改为「下载 ZIP + 资源管理器定位」由用户自行解压运行，前端不再调用本命令。
#[tauri::command]
pub async fn run_community_tool(
    category: String,
    id: String,
    launch_target: Option<String>,
) -> Result<(), String> {
    let Some(root) = download_tools_dir() else { return Err("无法定位安装目录".to_string()) };
    let tool_dir = root.join(&category).join(&id);
    if !tool_dir.exists() {
        return Err("工具未安装".to_string());
    }
    let exe = find_launch_exe(&tool_dir, launch_target.as_deref())
        .ok_or_else(|| "未找到可执行文件".to_string())?;
    let exe_str = exe.to_string_lossy().into_owned();
    let workdir = exe.parent().and_then(|p| p.to_str()).unwrap_or("").to_string();
    let _ = std::process::Command::new("cmd")
        .args(["/c", "start", "", &exe_str])
        .current_dir(workdir)
        .creation_flags(0x08000000)
        .spawn()
        .map_err(|e| format!("启动失败：{e}"))?;
    Ok(())
}

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use sysinfo::System;
use tempfile::TempDir;
use zip::ZipArchive;

const RELEASE_API: &str = "https://api.github.com/repos/yangbin1322/hongguo-player/releases/latest";
const RELEASES_PAGE: &str = "https://github.com/yangbin1322/hongguo-player/releases/latest";
const EXPANDED_ASSETS_PAGE: &str =
    "https://github.com/yangbin1322/hongguo-player/releases/expanded_assets/";
const MAX_ARCHIVE_BYTES: u64 = 150 * 1024 * 1024;
const MAX_EXTRACTED_BYTES: u64 = 500 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES: usize = 4096;

#[derive(Debug, Deserialize)]
struct Release {
    tag_name: String,
    prerelease: bool,
    draft: bool,
    assets: Vec<ReleaseAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct ReleaseAsset {
    name: String,
    #[serde(default)]
    size: Option<u64>,
    browser_download_url: String,
    digest: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HongguoPlayerStatus {
    installed_version: Option<String>,
    executable_path: Option<String>,
    install_directory: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HongguoPlayerReleaseInfo {
    version: String,
    asset_size: Option<u64>,
    release_url: String,
    sha256_available: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HongguoPlayerInstallResult {
    version: String,
    executable_path: String,
    checksum_verified: bool,
}

fn managed_root(install_directory: Option<&str>) -> Result<PathBuf, String> {
    if let Some(directory) = install_directory
        .map(str::trim)
        .filter(|path| !path.is_empty())
    {
        let path = PathBuf::from(directory);
        if !path.is_absolute() {
            return Err("红果播放器管理目录必须是绝对路径".to_string());
        }
        return Ok(path);
    }

    let executable =
        std::env::current_exe().map_err(|error| format!("无法定位工具箱程序目录: {error}"))?;
    let parent = executable
        .parent()
        .ok_or_else(|| "无法定位工具箱程序目录".to_string())?;
    Ok(parent.join("managed-apps").join("hongguo-player"))
}

fn executable_in(directory: &Path) -> PathBuf {
    directory.join("短剧播放器.exe")
}

fn version_key(tag: &str) -> Option<[u64; 3]> {
    let version = tag.strip_prefix('v').unwrap_or(tag);
    let mut parts = version.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some([major, minor, patch])
}

fn valid_release_tag(tag: &str) -> bool {
    tag.len() <= 64 && version_key(tag).is_some()
}

fn validate_release_size(size: Option<u64>) -> Result<(), String> {
    if size.is_some_and(|size| size == 0 || size > MAX_ARCHIVE_BYTES) {
        return Err("Windows 安装包大小超出允许范围".to_string());
    }
    Ok(())
}

fn validate_download_progress(downloaded: u64, expected_size: Option<u64>) -> Result<(), String> {
    if downloaded > MAX_ARCHIVE_BYTES || expected_size.is_some_and(|size| downloaded > size) {
        return Err("下载包超过允许范围或发行信息声明的大小".to_string());
    }
    Ok(())
}

fn validate_download_complete(downloaded: u64, expected_size: Option<u64>) -> Result<(), String> {
    if downloaded == 0 {
        return Err("下载包为空".to_string());
    }
    if expected_size.is_some_and(|size| downloaded != size) {
        return Err("下载包未完整接收".to_string());
    }
    Ok(())
}

fn parse_release_asset_url(
    candidate: &str,
    tag: &str,
    asset_name: &str,
) -> Result<url::Url, String> {
    let base =
        url::Url::parse("https://github.com").map_err(|_| "GitHub 地址解析失败".to_string())?;
    let parsed = base
        .join(candidate)
        .map_err(|_| "GitHub 安装包地址无效".to_string())?;
    let expected_path = format!("/yangbin1322/hongguo-player/releases/download/{tag}/{asset_name}");
    if parsed.scheme() != "https"
        || parsed.host_str() != Some("github.com")
        || parsed.path() != expected_path
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err("拒绝非 GitHub 官方发行页提供的下载地址".to_string());
    }
    Ok(parsed)
}

fn is_sha256_digest(digest: &str) -> bool {
    digest
        .strip_prefix("sha256:")
        .is_some_and(|hash| hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

fn release_page_asset_url(html: &str, tag: &str, asset_name: &str) -> Result<url::Url, String> {
    regex::Regex::new(r#"href="([^"]+/releases/download/[^"]+)""#)
        .map_err(|error| format!("初始化 GitHub 资产解析器失败: {error}"))?
        .captures_iter(html)
        .filter_map(|capture| capture.get(1))
        .find_map(|capture| parse_release_asset_url(capture.as_str(), tag, asset_name).ok())
        .ok_or_else(|| format!("正式版中没有找到 Windows 安装包: {asset_name}"))
}

fn release_page_asset_digest(html: &str, asset_name: &str) -> Option<String> {
    let pattern = format!(
        r#"aria-label="Copy to clipboard digest for {}"[^>]*?value="(sha256:[0-9a-fA-F]{{64}})""#,
        regex::escape(asset_name)
    );
    regex::Regex::new(&pattern)
        .ok()?
        .captures(html)
        .and_then(|capture| capture.get(1))
        .map(|capture| capture.as_str().to_ascii_lowercase())
}

fn installed_status(root: &Path) -> (Option<String>, Option<PathBuf>) {
    let versions_dir = root.join("versions");
    let Ok(entries) = fs::read_dir(&versions_dir) else {
        return (None, None);
    };

    entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if !path.is_dir() {
                return None;
            }
            let tag = entry.file_name().to_string_lossy().into_owned();
            let version = version_key(&tag)?;
            let executable = executable_in(&path);
            executable.is_file().then_some((version, tag, executable))
        })
        .max_by_key(|(version, _, _)| *version)
        .map(|(_, tag, executable)| (Some(tag), Some(executable)))
        .unwrap_or((None, None))
}

#[tauri::command]
pub fn get_hongguo_player_status(
    install_directory: Option<String>,
) -> Result<HongguoPlayerStatus, String> {
    let root = managed_root(install_directory.as_deref())?;
    let (installed_version, executable) = installed_status(&root);
    Ok(HongguoPlayerStatus {
        installed_version,
        executable_path: executable.map(|path| path.to_string_lossy().into_owned()),
        install_directory: root.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub fn select_hongguo_player_directory() -> Option<String> {
    rfd::FileDialog::new()
        .set_title("选择红果播放器管理目录")
        .pick_folder()
        .map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn open_hongguo_player_directory(install_directory: Option<String>) -> Result<(), String> {
    let root = managed_root(install_directory.as_deref())?;
    if !root.is_dir() {
        return Err("红果播放器管理目录尚未创建".to_string());
    }
    tauri_plugin_opener::open_path(&root, None::<&str>)
        .map_err(|error| format!("打开红果播放器管理目录失败: {error}"))
}

fn github_client(timeout: std::time::Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("LuanzhiToolbox")
        .timeout(timeout)
        .build()
        .map_err(|error| format!("初始化 GitHub 连接失败: {error}"))
}

async fn fetch_latest_from_api(
    client: &reqwest::Client,
) -> Result<(Release, ReleaseAsset), String> {
    let response = client
        .get(RELEASE_API)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| format!("连接 GitHub 失败: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("GitHub 返回错误状态: {}", response.status()));
    }

    let release: Release = response
        .json()
        .await
        .map_err(|error| format!("读取 GitHub 发行信息失败: {error}"))?;
    if release.draft || release.prerelease || !valid_release_tag(&release.tag_name) {
        return Err("GitHub 返回的不是有效正式版信息".to_string());
    }

    let expected_name = format!("hongguo-{}-windows-amd64.zip", release.tag_name);
    let asset = release
        .assets
        .iter()
        .find(|asset| asset.name == expected_name)
        .cloned()
        .ok_or_else(|| format!("正式版中没有找到 Windows 安装包: {expected_name}"))?;
    validate_release_size(asset.size)?;

    parse_release_asset_url(
        &asset.browser_download_url,
        &release.tag_name,
        &expected_name,
    )?;

    Ok((release, asset))
}

async fn fetch_latest_from_release_page(
    client: &reqwest::Client,
) -> Result<(Release, ReleaseAsset), String> {
    let latest_response = client
        .get(RELEASES_PAGE)
        .send()
        .await
        .map_err(|error| format!("读取 GitHub 正式版页面失败: {error}"))?;
    if !latest_response.status().is_success() {
        return Err(format!(
            "GitHub 正式版页面返回错误状态: {}",
            latest_response.status()
        ));
    }

    let latest_url = latest_response.url().clone();
    if latest_url.scheme() != "https" || latest_url.host_str() != Some("github.com") {
        return Err("GitHub 正式版页面跳转到了非官方地址".to_string());
    }
    let tag = latest_url
        .path_segments()
        .and_then(|mut parts| {
            let owner = parts.next()?;
            let repository = parts.next()?;
            let releases = parts.next()?;
            let kind = parts.next()?;
            let tag = parts.next()?;
            (owner == "yangbin1322"
                && repository == "hongguo-player"
                && releases == "releases"
                && kind == "tag")
                .then(|| tag.to_string())
        })
        .ok_or_else(|| "GitHub 未将 latest 跳转到正式版标签".to_string())?;
    if !valid_release_tag(&tag) {
        return Err("GitHub 正式版标签格式无效".to_string());
    }

    let expected_name = format!("hongguo-{}-windows-amd64.zip", tag);
    let assets_url = format!("{EXPANDED_ASSETS_PAGE}{tag}");
    let assets_response = client
        .get(assets_url)
        .send()
        .await
        .map_err(|error| format!("读取 GitHub 正式版资产失败: {error}"))?;
    if !assets_response.status().is_success() {
        return Err(format!(
            "GitHub 正式版资产页面返回错误状态: {}",
            assets_response.status()
        ));
    }
    let assets_html = assets_response
        .text()
        .await
        .map_err(|error| format!("读取 GitHub 正式版资产失败: {error}"))?;

    let asset_url = release_page_asset_url(&assets_html, &tag, &expected_name)?;
    let digest = release_page_asset_digest(&assets_html, &expected_name);

    let parsed = ReleaseAsset {
        name: expected_name,
        size: None,
        browser_download_url: asset_url.to_string(),
        digest,
    };
    Ok((
        Release {
            tag_name: tag,
            prerelease: false,
            draft: false,
            assets: vec![parsed.clone()],
        },
        parsed,
    ))
}

async fn fetch_latest_release() -> Result<(Release, ReleaseAsset), String> {
    let client = github_client(std::time::Duration::from_secs(30))?;
    match fetch_latest_from_api(&client).await {
        Ok(release) => Ok(release),
        Err(api_error) => fetch_latest_from_release_page(&client)
            .await
            .map_err(|page_error| format!("{api_error}; GitHub 页面备用检查也失败: {page_error}")),
    }
}

#[tauri::command]
pub async fn check_hongguo_player_update() -> Result<HongguoPlayerReleaseInfo, String> {
    let (release, asset) = fetch_latest_release().await?;
    Ok(HongguoPlayerReleaseInfo {
        version: release.tag_name,
        asset_size: asset.size,
        release_url: RELEASES_PAGE.to_string(),
        sha256_available: asset.digest.as_deref().is_some_and(is_sha256_digest),
    })
}

fn download_url(release: &Release, asset: &ReleaseAsset) -> Result<(), String> {
    let expected_name = format!("hongguo-{}-windows-amd64.zip", release.tag_name);
    parse_release_asset_url(
        &asset.browser_download_url,
        &release.tag_name,
        &expected_name,
    )?;
    Ok(())
}

async fn download_archive(
    url: &str,
    destination: &Path,
    expected_size: Option<u64>,
    expected_digest: Option<&str>,
) -> Result<bool, String> {
    let client = reqwest::Client::builder()
        .user_agent("LuanzhiToolbox")
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|error| format!("初始化下载器失败: {error}"))?;
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|error| format!("下载红果播放器失败: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("下载服务器返回错误状态: {}", response.status()));
    }

    let content_length = response.content_length();
    if content_length.is_some_and(|length| {
        length > MAX_ARCHIVE_BYTES || expected_size.is_some_and(|size| length != size)
    }) {
        return Err("下载包大小与 GitHub 发行信息不匹配".to_string());
    }

    let mut stream = response.bytes_stream();
    let mut output =
        File::create(destination).map_err(|error| format!("创建临时安装包失败: {error}"))?;
    let mut hasher = Sha256::new();
    let mut downloaded = 0_u64;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| format!("接收安装包失败: {error}"))?;
        downloaded = downloaded.saturating_add(chunk.len() as u64);
        validate_download_progress(downloaded, expected_size)?;
        hasher.update(&chunk);
        output
            .write_all(&chunk)
            .map_err(|error| format!("写入临时安装包失败: {error}"))?;
    }
    output
        .flush()
        .map_err(|error| format!("保存临时安装包失败: {error}"))?;
    validate_download_complete(downloaded, expected_size)?;

    let Some(digest) = expected_digest else {
        return Ok(false);
    };
    let Some(expected_hash) = digest.strip_prefix("sha256:") else {
        return Err("GitHub 返回了不支持的校验算法".to_string());
    };
    let actual_hash = format!("{:x}", hasher.finalize());
    if !actual_hash.eq_ignore_ascii_case(expected_hash) {
        return Err("SHA-256 校验失败，已拒绝安装".to_string());
    }
    Ok(true)
}

fn extract_archive(archive_path: &Path, destination: &Path) -> Result<(), String> {
    let archive_file =
        File::open(archive_path).map_err(|error| format!("打开安装包失败: {error}"))?;
    let mut archive =
        ZipArchive::new(archive_file).map_err(|error| format!("安装包 ZIP 无效: {error}"))?;
    if archive.len() == 0 || archive.len() > MAX_ARCHIVE_ENTRIES {
        return Err("安装包文件数量超出允许范围".to_string());
    }

    let mut expanded_size = 0_u64;
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|error| format!("读取安装包条目失败: {error}"))?;
        let relative_path = entry
            .enclosed_name()
            .ok_or_else(|| "安装包包含越界路径，已拒绝解压".to_string())?;
        if relative_path
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
        {
            return Err("安装包包含不安全路径，已拒绝解压".to_string());
        }
        if entry
            .unix_mode()
            .is_some_and(|mode| mode & 0o170000 == 0o120000)
        {
            return Err("安装包包含符号链接，已拒绝解压".to_string());
        }

        expanded_size = expanded_size.saturating_add(entry.size());
        if expanded_size > MAX_EXTRACTED_BYTES {
            return Err("安装包解压后体积超出允许范围".to_string());
        }

        let output_path = destination.join(relative_path);
        if entry.is_dir() {
            fs::create_dir_all(&output_path)
                .map_err(|error| format!("创建安装目录失败: {error}"))?;
            continue;
        }

        if let Some(parent) = output_path.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("创建安装目录失败: {error}"))?;
        }
        let uncompressed_size = entry.size();
        let mut output =
            File::create(&output_path).map_err(|error| format!("创建播放器文件失败: {error}"))?;
        let copied = std::io::copy(
            &mut entry.take(uncompressed_size.saturating_add(1)),
            &mut output,
        )
        .map_err(|error| format!("解压播放器文件失败: {error}"))?;
        if copied != uncompressed_size {
            return Err("安装包文件解压不完整".to_string());
        }
    }

    let executable = executable_in(destination);
    let mut file = File::open(&executable).map_err(|_| "安装包中缺少短剧播放器.exe".to_string())?;
    let mut signature = [0_u8; 2];
    file.read_exact(&mut signature)
        .map_err(|_| "播放器主程序无效".to_string())?;
    if signature != *b"MZ" {
        return Err("播放器主程序格式无效".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn install_hongguo_player_update(
    version: String,
    install_directory: Option<String>,
) -> Result<HongguoPlayerInstallResult, String> {
    if !valid_release_tag(&version) {
        return Err("红果版本号无效".to_string());
    }
    let (release, asset) = fetch_latest_release().await?;
    if release.tag_name != version {
        return Err("红果正式版已更新，请重新检查后再安装".to_string());
    }
    download_url(&release, &asset)?;

    let root = managed_root(install_directory.as_deref())?;
    let versions_dir = root.join("versions");
    fs::create_dir_all(&versions_dir)
        .map_err(|error| format!("无法写入红果播放器管理目录，请选择一个可写入的位置: {error}"))?;
    let install_dir = versions_dir.join(&release.tag_name);
    let executable = executable_in(&install_dir);

    if executable.is_file() {
        return Ok(HongguoPlayerInstallResult {
            version: release.tag_name,
            executable_path: executable.to_string_lossy().into_owned(),
            checksum_verified: false,
        });
    }
    if install_dir.exists() {
        return Err("该版本目录已存在但不完整，为保护已有文件未覆盖它".to_string());
    }

    let staging =
        TempDir::new_in(&versions_dir).map_err(|error| format!("创建临时版本目录失败: {error}"))?;
    let archive_path = staging.path().join("release.zip");
    let payload_path = staging.path().join("payload");
    fs::create_dir(&payload_path).map_err(|error| format!("创建解压目录失败: {error}"))?;
    let checksum_verified = download_archive(
        &asset.browser_download_url,
        &archive_path,
        asset.size,
        asset.digest.as_deref(),
    )
    .await?;
    extract_archive(&archive_path, &payload_path)?;

    fs::rename(&payload_path, &install_dir)
        .map_err(|error| format!("发布新版本目录失败: {error}"))?;

    Ok(HongguoPlayerInstallResult {
        version: release.tag_name,
        executable_path: executable.to_string_lossy().into_owned(),
        checksum_verified,
    })
}

#[tauri::command]
pub fn uninstall_hongguo_player(install_directory: Option<String>) -> Result<usize, String> {
    let root = managed_root(install_directory.as_deref())?;
    let versions_dir = root.join("versions");
    if !versions_dir.is_dir() {
        return Ok(0);
    }

    let mut managed_versions = Vec::new();
    let entries =
        fs::read_dir(&versions_dir).map_err(|error| format!("读取红果版本目录失败: {error}"))?;

    for entry in entries {
        let entry = entry.map_err(|error| format!("读取红果版本项失败: {error}"))?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }

        let tag = entry.file_name().to_string_lossy().into_owned();
        // 只删除工具箱创建的三段式版本目录，保留用户放入的其他内容。
        if version_key(&tag).is_none() || !executable_in(&path).is_file() {
            continue;
        }

        managed_versions.push((tag, path.clone(), executable_in(&path)));
    }

    let mut system = System::new();
    system.refresh_processes();
    let running_versions = managed_versions
        .iter()
        .filter(|(_, _, executable)| is_player_running(&system, executable))
        .map(|(tag, _, _)| tag.as_str())
        .collect::<Vec<_>>();
    if !running_versions.is_empty() {
        return Err(format!(
            "红果播放器 {} 正在运行，请先关闭播放器再卸载",
            running_versions.join("、")
        ));
    }

    let mut removed = 0_usize;
    let mut failures = Vec::new();
    for (_, path, _) in managed_versions {
        match fs::remove_dir_all(&path) {
            Ok(()) => removed += 1,
            Err(error) => failures.push(format!("{}: {error}", path.display())),
        }
    }

    if failures.is_empty() {
        Ok(removed)
    } else {
        Err(format!(
            "有 {} 个红果版本目录未能删除，可能仍在运行：{}",
            failures.len(),
            failures.join("；")
        ))
    }
}

fn is_player_running(system: &System, executable: &Path) -> bool {
    let Some(expected_name) = executable.file_name() else {
        return false;
    };
    let expected_name = expected_name.to_string_lossy();
    let expected_path = executable
        .canonicalize()
        .ok()
        .map(|path| path.to_string_lossy().to_lowercase());

    system.processes().values().any(|process| {
        if !process.name().eq_ignore_ascii_case(expected_name.as_ref()) {
            return false;
        }

        let Some(running_path) = process.exe() else {
            return true;
        };
        let Some(expected_path) = expected_path.as_deref() else {
            return true;
        };
        running_path
            .canonicalize()
            .ok()
            .is_none_or(|path| path.to_string_lossy().eq_ignore_ascii_case(expected_path))
    })
}

#[cfg(test)]
mod tests {
    use super::{
        is_sha256_digest, parse_release_asset_url, release_page_asset_digest,
        release_page_asset_url, valid_release_tag, validate_download_complete,
        validate_download_progress, validate_release_size, version_key, ReleaseAsset,
        MAX_ARCHIVE_BYTES,
    };

    #[test]
    fn accepts_only_stable_numeric_release_tags() {
        assert!(valid_release_tag("v1.2.32"));
        assert!(valid_release_tag("1.2.32"));
        assert!(!valid_release_tag("beta-2026-11-25"));
        assert!(!valid_release_tag("v1.2.32/../../other"));
        assert!(!valid_release_tag("v1.2"));
    }

    #[test]
    fn compares_numeric_version_parts() {
        assert!(version_key("v1.10.0") > version_key("v1.9.9"));
    }

    #[test]
    fn accepts_unknown_release_size_but_rejects_invalid_known_sizes() {
        assert!(validate_release_size(None).is_ok());
        assert!(validate_release_size(Some(1)).is_ok());
        assert!(validate_release_size(Some(0)).is_err());
        assert!(validate_release_size(Some(MAX_ARCHIVE_BYTES + 1)).is_err());
    }

    #[test]
    fn accepts_release_metadata_without_an_asset_size() {
        let asset: ReleaseAsset = serde_json::from_str(
            r#"{"name":"hongguo-v1.2.33-windows-amd64.zip","browser_download_url":"https://github.com/yangbin1322/hongguo-player/releases/download/v1.2.33/hongguo-v1.2.33-windows-amd64.zip"}"#,
        )
        .unwrap();
        assert_eq!(asset.size, None);
    }

    #[test]
    fn bounds_downloads_when_release_size_is_unknown() {
        assert!(validate_download_progress(1, None).is_ok());
        assert!(validate_download_progress(MAX_ARCHIVE_BYTES, None).is_ok());
        assert!(validate_download_progress(MAX_ARCHIVE_BYTES + 1, None).is_err());
        assert!(validate_download_progress(11, Some(10)).is_err());
        assert!(validate_download_complete(1, None).is_ok());
        assert!(validate_download_complete(0, None).is_err());
        assert!(validate_download_complete(10, Some(10)).is_ok());
        assert!(validate_download_complete(9, Some(10)).is_err());
    }

    #[test]
    fn accepts_only_the_exact_official_asset_url() {
        let asset = "hongguo-v1.2.32-windows-amd64.zip";
        assert!(parse_release_asset_url(
            &format!("/yangbin1322/hongguo-player/releases/download/v1.2.32/{asset}"),
            "v1.2.32",
            asset
        )
        .is_ok());
        assert!(parse_release_asset_url(
            &format!("https://example.com/releases/download/v1.2.32/{asset}"),
            "v1.2.32",
            asset
        )
        .is_err());
        assert!(parse_release_asset_url(
            &format!("/yangbin1322/other/releases/download/v1.2.32/{asset}"),
            "v1.2.32",
            asset
        )
        .is_err());
    }

    #[test]
    fn accepts_only_complete_sha256_digests() {
        assert!(is_sha256_digest(&format!("sha256:{}", "a".repeat(64))));
        assert!(!is_sha256_digest("sha256:abc"));
        assert!(!is_sha256_digest(&format!("sha256:{}", "g".repeat(64))));
    }

    #[test]
    fn parses_the_exact_windows_zip_and_digest_from_release_html() {
        let asset = "hongguo-v1.2.33-windows-amd64.zip";
        let digest = format!("sha256:{}", "a".repeat(64));
        let html = format!(
            r#"<a href="/yangbin1322/hongguo-player/releases/download/v1.2.33/{asset}"></a><clipboard-copy aria-label="Copy to clipboard digest for {asset}" value="{digest}"></clipboard-copy>"#
        );

        let parsed = release_page_asset_url(&html, "v1.2.33", asset).unwrap();
        assert_eq!(
            parsed.path(),
            format!("/yangbin1322/hongguo-player/releases/download/v1.2.33/{asset}")
        );
        assert_eq!(
            release_page_asset_digest(&html, asset).as_deref(),
            Some(digest.as_str())
        );
    }
}

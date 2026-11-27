use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use serde::{Deserialize, Serialize};
use std::process::Command;
use tauri::Manager;
use winreg::enums::*;
use winreg::RegKey;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const PAWNIO_SETUP_URL: &str =
    "https://github.com/namazso/PawnIO.Setup/releases/download/2.2.0/PawnIO_setup.exe";
const PAWNIO_SETUP_SHA256: &str =
    "1f519a22e47187f70a1379a48ca604981c4fcf694f4e65b734aaa74a9fba3032";
const PAWNIO_SETUP_MAX_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Serialize, Deserialize)]
pub struct PawnIoStatus {
    /// 是否已安装
    pub installed: bool,
    /// 已安装版本（如 "2.2.0"）
    pub version: Option<String>,
    /// 安装路径
    pub install_path: Option<String>,
}

/// 检查 PawnIO 是否已安装（同 LHM PawnIo.IsInstalled 的注册表检测逻辑）
fn check_pawnio_installed() -> bool {
    let path = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\PawnIO";

    // 尝试 64 位注册表视图
    if let Ok(key) = RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags(path, KEY_READ | KEY_WOW64_64KEY)
    {
        if key.get_value::<String, _>("DisplayVersion").is_ok() {
            return true;
        }
    }

    // 尝试 32 位注册表视图（WoW64）
    if let Ok(key) = RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags(path, KEY_READ | KEY_WOW64_32KEY)
    {
        if key.get_value::<String, _>("DisplayVersion").is_ok() {
            return true;
        }
    }

    false
}

/// 获取已安装的 PawnIO 版本和路径
fn get_pawnio_info() -> (Option<String>, Option<String>) {
    let path = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\PawnIO";

    for flag in &[KEY_WOW64_64KEY, KEY_WOW64_32KEY] {
        if let Ok(key) = RegKey::predef(HKEY_LOCAL_MACHINE)
            .open_subkey_with_flags(path, KEY_READ | *flag)
        {
            let ver = key.get_value::<String, _>("DisplayVersion").ok();
            let loc = key.get_value::<String, _>("InstallLocation").ok();
            if ver.is_some() {
                return (ver, loc);
            }
        }
    }

    (None, None)
}

/// 检查 PawnIO 驱动安装状态
#[tauri::command]
pub async fn check_pawnio_status() -> PawnIoStatus {
    let (version, install_path) = get_pawnio_info();
    PawnIoStatus {
        installed: version.is_some(),
        version,
        install_path,
    }
}

fn pawnio_setup_hash_matches(bytes: &[u8]) -> bool {
    format!("{:x}", Sha256::digest(bytes)) == PAWNIO_SETUP_SHA256
}

/// 按需从官方发布页获取固定版本，校验通过后缓存在应用缓存目录。
async fn ensure_pawnio_setup(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("获取 PawnIO 缓存目录失败: {}", e))?
        .join("third-party")
        .join("pawnio")
        .join("2.2.0");
    std::fs::create_dir_all(&cache_dir).map_err(|e| format!("创建 PawnIO 缓存目录失败: {}", e))?;

    let installer = cache_dir.join("PawnIO_setup.exe");
    if let Ok(bytes) = std::fs::read(&installer) {
        if pawnio_setup_hash_matches(&bytes) {
            return Ok(installer);
        }
        std::fs::remove_file(&installer).map_err(|e| format!("移除无效 PawnIO 缓存失败: {}", e))?;
    }

    let client = reqwest::Client::builder()
        .user_agent("LuanzhiToolbox-PawnIO-Setup")
        .build()
        .map_err(|e| format!("创建 PawnIO 下载客户端失败: {}", e))?;
    let response = client
        .get(PAWNIO_SETUP_URL)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| format!("下载 PawnIO 安装器失败: {}", e))?;
    if response.url().scheme() != "https" {
        return Err("PawnIO 安装器下载未使用 HTTPS".to_string());
    }
    if response
        .content_length()
        .is_some_and(|length| length > PAWNIO_SETUP_MAX_BYTES as u64)
    {
        return Err("PawnIO 安装器大小超过限制".to_string());
    }

    let mut stream = response.bytes_stream();
    let mut bytes = Vec::with_capacity(3 * 1024 * 1024);
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("读取 PawnIO 安装器失败: {}", e))?;
        if bytes.len() + chunk.len() > PAWNIO_SETUP_MAX_BYTES {
            return Err("PawnIO 安装器大小超过限制".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    if !pawnio_setup_hash_matches(&bytes) {
        return Err("PawnIO 安装器 SHA-256 校验失败".to_string());
    }

    let temporary = cache_dir.join("PawnIO_setup.exe.download");
    std::fs::write(&temporary, &bytes).map_err(|e| format!("缓存 PawnIO 安装器失败: {}", e))?;
    std::fs::rename(&temporary, &installer).map_err(|e| format!("保存 PawnIO 安装器失败: {}", e))?;
    Ok(installer)
}

/// 提取到临时目录后提权运行安装器并等待完成（同 LHM WaitForExit，关键！）
fn run_pawnio_setup(exe: &std::path::Path, flag: &str) -> Result<(), String> {
    // 提取到临时目录（同 LHM ExtractPawnIO）
    let temp_dir = std::env::temp_dir().join("Luanzhi_PawnIO");
    let _ = std::fs::create_dir_all(&temp_dir);
    let temp_exe = temp_dir.join("PawnIO_setup.exe");

    std::fs::copy(exe, &temp_exe)
        .map_err(|e| format!("复制安装程序失败: {}", e))?;

    let ps_script = format!(
        "Start-Process -FilePath '{}' -ArgumentList '{}' -Verb RunAs -Wait -WindowStyle Hidden",
        temp_exe.to_string_lossy().replace('\'', "''"),
        flag
    );

    let output = Command::new("powershell")
        .args(["-WindowStyle", "Hidden", "-NoProfile", "-Command", &ps_script])
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .output()
        .map_err(|e| format!("启动安装程序失败: {}", e))?;

    // 清理临时文件（同 LHM File.Delete）
    let _ = std::fs::remove_file(&temp_exe);
    let _ = std::fs::remove_dir(&temp_dir);

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("操作失败: {}", stderr));
    }
    Ok(())
}

/// 安装 PawnIO 驱动（同 LHM InstallPawnIO 流程：提取 → 提权运行 -install 并等待完成）
#[tauri::command]
pub async fn install_pawnio_driver(app: tauri::AppHandle) -> Result<String, String> {
    // 如果已安装，直接返回
    if check_pawnio_installed() {
        return Ok("already_installed".to_string());
    }

    let resource_path = ensure_pawnio_setup(&app).await?;
    run_pawnio_setup(&resource_path, "-install")?;

    // 等待注册表写入并验证
    std::thread::sleep(std::time::Duration::from_secs(3));
    if check_pawnio_installed() {
        Ok("success".to_string())
    } else {
        Err("安装验证失败：注册表中未检测到 PawnIO 信息，请尝试手动安装".to_string())
    }
}

/// 卸载 PawnIO 驱动（提权运行 -uninstall 并等待完成，验证注册表移除）
#[tauri::command]
pub async fn uninstall_pawnio_driver(app: tauri::AppHandle) -> Result<String, String> {
    // 如果未安装，直接返回
    if !check_pawnio_installed() {
        return Ok("not_installed".to_string());
    }

    let resource_path = ensure_pawnio_setup(&app).await?;
    run_pawnio_setup(&resource_path, "-uninstall")?;

    // 等待注册表移除并验证
    std::thread::sleep(std::time::Duration::from_secs(3));
    if !check_pawnio_installed() {
        Ok("success".to_string())
    } else {
        Err("卸载验证失败：注册表中仍检测到 PawnIO 信息，请尝试手动卸载".to_string())
    }
}

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
#[cfg(target_os = "windows")]
use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ};
#[cfg(target_os = "windows")]
use winreg::RegKey;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[cfg(target_os = "windows")]
fn registered_install_matches(directory: &Path) -> bool {
    let Ok(expected) = directory.canonicalize() else {
        return false;
    };
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let uninstall_keys = [
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\NexBox",
        r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\NexBox",
    ];

    uninstall_keys.iter().any(|key_path| {
        hklm.open_subkey_with_flags(key_path, KEY_READ)
            .ok()
            .and_then(|key| key.get_value::<String, _>("InstallLocation").ok())
            .and_then(|path| PathBuf::from(path).canonicalize().ok())
            .is_some_and(|registered| {
                registered
                    .to_string_lossy()
                    .eq_ignore_ascii_case(&expected.to_string_lossy())
            })
    })
}

#[cfg(not(target_os = "windows"))]
fn registered_install_matches(_directory: &Path) -> bool {
    false
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolboxInstallInfo {
    pub executable_path: String,
    pub install_directory: String,
    pub uninstaller_path: Option<String>,
    pub uninstaller_available: bool,
}

fn current_install_paths() -> Result<(PathBuf, PathBuf), String> {
    let executable =
        std::env::current_exe().map_err(|error| format!("无法获取乱枝工具箱程序路径: {error}"))?;
    let directory = executable
        .parent()
        .ok_or_else(|| "无法定位乱枝工具箱安装目录".to_string())?
        .to_path_buf();
    Ok((executable, directory))
}

#[tauri::command]
pub fn get_toolbox_install_info() -> Result<ToolboxInstallInfo, String> {
    let (executable, directory) = current_install_paths()?;
    let uninstaller = directory.join("Uninstnexbox.exe");
    let uninstaller_available = uninstaller.is_file() && registered_install_matches(&directory);

    Ok(ToolboxInstallInfo {
        executable_path: executable.display().to_string(),
        install_directory: directory.display().to_string(),
        uninstaller_path: uninstaller_available.then(|| uninstaller.display().to_string()),
        uninstaller_available,
    })
}

#[tauri::command]
pub fn open_toolbox_install_directory() -> Result<(), String> {
    let (_, directory) = current_install_paths()?;
    if !directory.is_dir() {
        return Err("乱枝工具箱安装目录不存在".to_string());
    }
    tauri_plugin_opener::open_path(&directory, None::<&str>)
        .map_err(|error| format!("打开乱枝工具箱安装目录失败: {error}"))
}

#[tauri::command]
pub fn launch_toolbox_uninstaller(app: tauri::AppHandle) -> Result<(), String> {
    let (_, directory) = current_install_paths()?;
    let uninstaller = directory.join("Uninstnexbox.exe");
    if !uninstaller.is_file() || !registered_install_matches(&directory) {
        return Err("当前程序目录与安装器登记位置不匹配，已阻止启动卸载程序".to_string());
    }

    let mut command = Command::new(&uninstaller);
    #[cfg(target_os = "windows")]
    command.creation_flags(CREATE_NO_WINDOW);
    command
        .spawn()
        .map_err(|error| format!("启动乱枝工具箱卸载程序失败: {error}"))?;

    // 先交给独立卸载器接管，再退出当前进程，避免主程序锁住安装目录。
    app.exit(0);
    Ok(())
}

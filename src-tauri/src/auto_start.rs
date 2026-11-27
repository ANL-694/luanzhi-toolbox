use std::process::Command;

const TASK_NAME: &str = "Luanzhi";

/// 执行命令（隐藏窗口）
#[cfg(windows)]
fn exec_hidden(cmd: &str, args: &[&str]) -> Result<std::process::Output, String> {
    use std::os::windows::process::CommandExt;
    Command::new(cmd)
        .args(args)
        .creation_flags(0x08000000)
        .output()
        .map_err(|e| format!("执行 {} 失败: {}", cmd, e))
}

// ========== 主方案：任务计划程序（onlogon + /rl highest，管理员静默启动） ==========

/// 创建任务计划：用户登录时以最高权限启动 Luanzhi（不弹 UAC）
/// schtasks /create /tn "Luanzhi" /tr "\"exe\" [--autostart]" /sc onlogon /rl highest /f
/// 必须指定 /rl highest：Luanzhi 的 manifest 是 requireAdministrator，
/// 计划任务以最高权限静默启动，避免开机弹 UAC 导致不自启。
/// minimized_start 为 true 时追加 --autostart，主程序据此隐藏窗口静默启动。
#[cfg(windows)]
fn create_scheduled_task(exe_path: &str, minimized_start: bool) -> Result<(), String> {
    let run_cmd = if minimized_start {
        format!("\"{}\" --autostart", exe_path)
    } else {
        format!("\"{}\"", exe_path)
    };

    // /delay 增加约 5 秒启动延迟：登录瞬间桌面合成器/GPU 驱动尚未就绪时，
    // 若立刻以最高权限拉起 WebView2 主窗口，个别机器会出现前端初始化失败、
    // 界面打不开（只启动后端）、托盘无响应的问题。延迟 5 秒待桌面就绪后再启动，
    // 从根源规避该时序脆弱点，同时基本不影响开机可用感。
    let output = exec_hidden("schtasks", &[
        "/create",
        "/tn", TASK_NAME,
        "/tr", &run_cmd,
        "/sc", "onlogon",
        "/rl", "highest",
        "/delay", "0000:05",
        "/f",
    ])?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("创建计划任务失败: {}", stderr.trim()));
    }

    log::info!("计划任务已创建: {} -> {}", TASK_NAME, run_cmd);
    Ok(())
}

/// 删除当前应用的计划任务。
#[cfg(windows)]
fn remove_scheduled_task() -> Result<(), String> {
    let output = exec_hidden("schtasks", &[
        "/delete",
        "/tn", TASK_NAME,
        "/f",
    ])?;

    if output.status.success() {
        log::info!("计划任务已删除: {}", TASK_NAME);
        return Ok(());
    }

    // 删除失败：可能是任务不存在（不同系统错误文本不一，甚至 stderr 为空）
    // 用 query 二次确认，任务确实不存在则视为成功跳过，避免误报失败
    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    let combined = format!("{} {}", stderr, stdout);
    let lower = combined.to_lowercase();

    let not_found = lower.contains("cannot find")
        || lower.contains("does not exist")
        || lower.contains("system cannot find")
        || lower.contains("不存在")
        || lower.contains("找不到")
        || lower.contains("没有找到");
    if not_found || !check_scheduled_task() {
        log::info!("计划任务不存在，跳过删除");
        return Ok(());
    }

    if lower.contains("denied") || lower.contains("access denied") || lower.contains("拒绝访问") || lower.contains("权限") {
        return Err("需要管理员权限，请以管理员身份运行后重试".to_string());
    }

    Err(format!("删除计划任务失败: {}", combined.trim()))
}

/// 检查当前应用的计划任务是否存在。
#[cfg(windows)]
fn check_scheduled_task() -> bool {
    match exec_hidden("schtasks", &["/query", "/tn", TASK_NAME]) {
        Ok(output) => output.status.success(),
        Err(_) => false,
    }
}

// ========== Tauri Commands ==========

#[tauri::command]
pub async fn set_luanzhi_auto_start(enable: bool, minimized_start: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        if enable {
            let app_path = std::env::current_exe()
                .map_err(|e| format!("获取程序路径失败: {}", e))?
                .to_string_lossy()
                .replace("/", "\\");

            log::info!("准备设置开机自启（计划任务），最小化启动={}", minimized_start);

            // 主方案：任务计划程序（管理员静默启动，不弹 UAC）
            create_scheduled_task(&app_path, minimized_start)?;

            if check_scheduled_task() {
                log::info!("开机自启设置成功（计划任务）");
                return Ok(());
            }
            return Err("开机自启设置失败：计划任务创建未生效".to_string());
        } else {
            remove_scheduled_task()?;
            log::info!("开机自启已关闭");
            Ok(())
        }
    }

    #[cfg(not(windows))]
    {
        let _ = enable;
        Err("当前平台不支持开机自启动设置".to_string())
    }
}

#[tauri::command]
pub async fn check_luanzhi_auto_start() -> Result<bool, String> {
    #[cfg(windows)]
    {
        Ok(check_scheduled_task())
    }

    #[cfg(not(windows))]
    {
        Ok(false)
    }
}

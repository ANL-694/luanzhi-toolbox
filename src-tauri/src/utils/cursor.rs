#[cfg(windows)]
use serde::Serialize;

#[cfg(windows)]
#[derive(Serialize)]
pub struct CursorPosition {
    pub x: i32,
    pub y: i32,
}

/// 获取全局鼠标光标位置 (物理屏幕坐标)
#[cfg(windows)]
#[tauri::command]
pub fn get_cursor_position() -> Result<CursorPosition, String> {
    use winapi::um::winuser::GetCursorPos;
    use winapi::shared::windef::POINT;

    let mut point = POINT { x: 0, y: 0 };
    let result = unsafe { GetCursorPos(&mut point) };
    if result == 0 {
        return Err("GetCursorPos failed".to_string());
    }
    Ok(CursorPosition {
        x: point.x,
        y: point.y,
    })
}

#[cfg(not(windows))]
#[tauri::command]
pub fn get_cursor_position() -> Result<serde_json::Value, String> {
    Err("get_cursor_position is only supported on Windows".to_string())
}

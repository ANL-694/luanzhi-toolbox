use tauri_plugin_os::locale;

pub fn get_mapped_locale() -> String {
    let locale = locale().unwrap_or_else(|| "en".to_string());
    let matched_locale;

    #[cfg(target_os = "macos")]
    {
        let language_map = [
            ("de", vec!["de"]),
            ("fr", vec!["fr"]),
            ("ja", vec!["ja"]),
            ("zh-Hans", vec!["zh-Hans", "wuu-Hans", "yue-Hans"]),
            ("zh-Hant", vec!["zh-Hant", "yue-Hant"]),
        ];

        matched_locale = language_map
            .iter()
            .find(|(_, locales)| locales.iter().any(|l| locale.starts_with(l)))
            .map(|(mapped, _)| mapped.to_string());
    }

    #[cfg(not(target_os = "macos"))]
    {
        let language_map = [
            ("de", vec!["de"]),
            ("fr", vec!["fr"]),
            ("ja", vec!["ja"]),
            ("zh-Hans", vec!["zh-CN", "zh-SG"]),
            ("zh-Hant", vec!["zh-TW", "zh-HK", "zh-MO"]),
        ];

        matched_locale = language_map
            .iter()
            .find(|(_, locales)| locales.iter().any(|l| locale.starts_with(l)))
            .map(|(mapped, _)| mapped.to_string());
    }

    matched_locale.unwrap_or_else(|| "en".to_string())
}

#[tauri::command]
pub fn get_system_locale() -> String {
    get_mapped_locale()
}

#[tauri::command]
pub fn get_system_username() -> String {
    // 用 var_os + to_string_lossy：Windows 环境变量为 UTF-16，
    // 中文用户名经 Rust 转 UTF-8 不会乱码；非 UTF-8 时也安全降级
    #[cfg(target_os = "windows")]
    {
        std::env::var_os("USERNAME")
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    }

    #[cfg(not(target_os = "windows"))]
    {
        std::env::var_os("USER")
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    }
}

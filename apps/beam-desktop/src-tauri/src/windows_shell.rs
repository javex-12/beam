#[cfg(target_os = "windows")]
pub fn is_context_menu_registered() -> bool {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    hkcu.open_subkey(r"Software\Classes\*\shell\SendViaBEAM").is_ok()
}

#[cfg(not(target_os = "windows"))]
pub fn is_context_menu_registered() -> bool {
    false
}

#[cfg(target_os = "windows")]
pub fn set_context_menu_registered(enabled: bool) -> Result<(), String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let classes_shell = r"Software\Classes\*\shell\SendViaBEAM";

    if enabled {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let exe_str = exe.to_string_lossy();
        let (key, _) = hkcu.create_subkey(classes_shell).map_err(|e| e.to_string())?;
        key.set_value("", &"Send via BEAM").map_err(|e| e.to_string())?;
        key.set_value("Icon", &format!("{exe_str},0")).map_err(|e| e.to_string())?;

        let (cmd_key, _) = key.create_subkey("command").map_err(|e| e.to_string())?;
        cmd_key
            .set_value("", &format!("\"{exe_str}\" --send \"%1\""))
            .map_err(|e| e.to_string())?;
    } else {
        let _ = hkcu.delete_subkey_all(classes_shell);
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn set_context_menu_registered(_enabled: bool) -> Result<(), String> {
    Ok(())
}

pub fn open_in_folder(path: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .args(["/select,", path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
    }
    Ok(())
}

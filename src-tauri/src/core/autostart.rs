use anyhow::{anyhow, Result};

const RUN_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const APP_VALUE_NAME: &str = "AIBalanceMonitor";

#[cfg(windows)]
pub fn set_autostart(enabled: bool) -> Result<()> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    unsafe {
        let subkey = to_wide(RUN_SUBKEY);
        let mut hkey: HKEY = ptr::null_mut();
        let rc = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            0,
            KEY_SET_VALUE,
            &mut hkey,
        );
        if rc != 0 {
            return Err(anyhow!("打开 Windows 启动项注册表失败 (code={rc})"));
        }

        let value_name = to_wide(APP_VALUE_NAME);
        if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| anyhow!("无法定位当前程序路径: {e}"))?;
            let cmd = format!("\"{}\"", exe.to_string_lossy());
            let wide_cmd = to_wide(&cmd);
            let set_rc = RegSetValueExW(
                hkey,
                value_name.as_ptr(),
                0,
                REG_SZ,
                wide_cmd.as_ptr() as *const u8,
                (wide_cmd.len() * 2) as u32,
            );
            RegCloseKey(hkey);
            if set_rc != 0 {
                return Err(anyhow!("写入开机自启注册表失败 (code={set_rc})"));
            }
        } else {
            let _ = RegDeleteValueW(hkey, value_name.as_ptr());
            RegCloseKey(hkey);
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn set_autostart(_enabled: bool) -> Result<()> {
    Ok(())
}

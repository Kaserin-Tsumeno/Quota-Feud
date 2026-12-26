use anyhow::{anyhow, Result};
use reqwest::{Client, Proxy};
use std::time::Duration;

/// Reads OS system proxy:
/// - Windows: WinINet (`HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings`)
/// - macOS: `scutil --proxy` (HTTPSEnable / HTTPEnable)
/// - Fallback: HTTPS_PROXY / HTTP_PROXY env vars
pub fn detect_system_proxy() -> Option<String> {
    #[cfg(windows)]
    {
        if let Some(p) = read_windows_system_proxy() {
            return Some(p);
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(p) = read_macos_system_proxy() {
            return Some(p);
        }
    }
    for key in ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"] {
        if let Ok(val) = std::env::var(key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn read_macos_system_proxy() -> Option<String> {
    let out = std::process::Command::new("scutil")
        .arg("--proxy")
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    parse_scutil_proxy_output(&text)
}

/// 解析 macOS `scutil --proxy` 输出，优先读取开启的 HTTPS 代理，其次 HTTP 代理。
pub fn parse_scutil_proxy_output(text: &str) -> Option<String> {
    let mut kv = std::collections::HashMap::<String, String>::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim();
            let val = v.trim();
            if !key.is_empty() && !val.is_empty() {
                kv.insert(key.to_string(), val.to_string());
            }
        }
    }
    if kv.get("HTTPSEnable").map(String::as_str) == Some("1") {
        if let (Some(host), Some(port)) = (kv.get("HTTPSProxy"), kv.get("HTTPSPort")) {
            if !host.is_empty() && !port.is_empty() {
                return Some(format!("http://{host}:{port}"));
            }
        }
    }
    if kv.get("HTTPEnable").map(String::as_str) == Some("1") {
        if let (Some(host), Some(port)) = (kv.get("HTTPProxy"), kv.get("HTTPPort")) {
            if !host.is_empty() && !port.is_empty() {
                return Some(format!("http://{host}:{port}"));
            }
        }
    }
    None
}

#[cfg(windows)]
fn read_windows_system_proxy() -> Option<String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, REG_DWORD,
        REG_SZ,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    unsafe {
        let subkey = to_wide(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings");
        let mut hkey: HKEY = ptr::null_mut();
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
            return None;
        }

        let enable_name = to_wide("ProxyEnable");
        let mut reg_type: u32 = 0;
        let mut enable_val: u32 = 0;
        let mut enable_len: u32 = std::mem::size_of::<u32>() as u32;
        let rc = RegQueryValueExW(
            hkey,
            enable_name.as_ptr(),
            ptr::null(),
            &mut reg_type,
            &mut enable_val as *mut u32 as *mut u8,
            &mut enable_len,
        );
        if rc != 0 || reg_type != REG_DWORD || enable_val == 0 {
            RegCloseKey(hkey);
            return None;
        }

        let server_name = to_wide("ProxyServer");
        let mut buf_len: u32 = 0;
        let mut srv_type: u32 = 0;
        let rc2 = RegQueryValueExW(
            hkey,
            server_name.as_ptr(),
            ptr::null(),
            &mut srv_type,
            ptr::null_mut(),
            &mut buf_len,
        );
        if rc2 != 0 || srv_type != REG_SZ || buf_len == 0 {
            RegCloseKey(hkey);
            return None;
        }

        let mut wide_buf = vec![0u16; (buf_len as usize / 2) + 1];
        let rc3 = RegQueryValueExW(
            hkey,
            server_name.as_ptr(),
            ptr::null(),
            &mut srv_type,
            wide_buf.as_mut_ptr() as *mut u8,
            &mut buf_len,
        );
        RegCloseKey(hkey);
        if rc3 != 0 {
            return None;
        }

        let end = wide_buf.iter().position(|&c| c == 0).unwrap_or(wide_buf.len());
        let raw = String::from_utf16_lossy(&wide_buf[..end]).trim().to_string();
        if raw.is_empty() {
            return None;
        }
        // Handle formats like "127.0.0.1:7890" or "http=127.0.0.1:7890;https=127.0.0.1:7890"
        let addr = if raw.contains('=') {
            raw.split(';')
                .find_map(|part| {
                    let (k, v) = part.split_once('=')?;
                    if k.eq_ignore_ascii_case("https") || k.eq_ignore_ascii_case("http") {
                        Some(v.trim().to_string())
                    } else {
                        None
                    }
                })
                .unwrap_or(raw)
        } else {
            raw
        };
        if addr.starts_with("http://") || addr.starts_with("https://") || addr.starts_with("socks")
        {
            Some(addr)
        } else {
            Some(format!("http://{addr}"))
        }
    }
}

/// Builds a reqwest Client honoring per-provider proxy routing:
/// - "direct": bypasses all proxies (`no_proxy`)
/// - "system": uses detected Windows system proxy (or direct if disabled)
/// - "custom": forces the specified proxy URL (e.g. `http://127.0.0.1:7890`)
pub fn build_client(proxy_mode: &str, proxy_url: &str, timeout_secs: u64) -> Result<Client> {
    build_client_with_connect(proxy_mode, proxy_url, timeout_secs, timeout_secs.clamp(3, 15))
}

pub fn build_client_with_connect(
    proxy_mode: &str,
    proxy_url: &str,
    timeout_secs: u64,
    connect_timeout_secs: u64,
) -> Result<Client> {
    let mut builder = Client::builder()
        .timeout(Duration::from_secs(timeout_secs.max(3)))
        .connect_timeout(Duration::from_secs(connect_timeout_secs.clamp(2, 15)))
        .user_agent("QuotaFeud/1.0");

    match proxy_mode {
        "direct" => {
            builder = builder.no_proxy();
        }
        "custom" => {
            let trimmed = proxy_url.trim();
            if trimmed.is_empty() {
                return Err(anyhow!("自定义代理地址为空，请填写如 http://127.0.0.1:7890"));
            }
            builder = builder.no_proxy().proxy(
                Proxy::all(trimmed)
                    .map_err(|e| anyhow!("无效代理地址 ({trimmed}): {e}"))?,
            );
        }
        "system" => {
            if let Some(sys_proxy) = detect_system_proxy() {
                builder = builder.no_proxy().proxy(
                    Proxy::all(&sys_proxy)
                        .map_err(|e| anyhow!("系统代理格式无效 ({sys_proxy}): {e}"))?,
                );
            } else {
                builder = builder.no_proxy();
            }
        }
        _ => {
            builder = builder.no_proxy();
        }
    }

    builder
        .build()
        .map_err(|e| anyhow!("构建 HTTP 客户端失败: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_macos_scutil_https_and_http_proxy() {
        let sample = r#"
<dictionary> {
  HTTPEnable : 1
  HTTPPort : 7890
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 7891
  HTTPSProxy : 127.0.0.1
  SOCKSEnable : 1
  SOCKSPort : 7892
  SOCKSProxy : 127.0.0.1
}
"#;
        assert_eq!(
            parse_scutil_proxy_output(sample).as_deref(),
            Some("http://127.0.0.1:7891")
        );

        let http_only = r#"
<dictionary> {
  HTTPEnable : 1
  HTTPPort : 10809
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 0
}
"#;
        assert_eq!(
            parse_scutil_proxy_output(http_only).as_deref(),
            Some("http://127.0.0.1:10809")
        );

        let disabled = "<dictionary> {\n  HTTPEnable : 0\n  HTTPSEnable : 0\n}\n";
        assert_eq!(parse_scutil_proxy_output(disabled), None);
    }
}

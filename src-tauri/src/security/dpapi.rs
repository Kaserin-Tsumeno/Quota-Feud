use anyhow::{anyhow, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine};

/// Encrypts a UTF-8 secret string using Windows DPAPI (CryptProtectData),
/// bound to the current Windows user account. No master password required,
/// and the ciphertext cannot be decrypted on another machine or user profile.
#[cfg(windows)]
pub fn encrypt_secret(plaintext: &str) -> Result<String> {
    use std::ptr;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    if plaintext.is_empty() {
        return Ok(String::new());
    }

    let mut data_in = CRYPT_INTEGER_BLOB {
        cbData: plaintext.len() as u32,
        pbData: plaintext.as_ptr() as *mut u8,
    };
    let mut data_out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };

    let ok = unsafe {
        CryptProtectData(
            &mut data_in,
            ptr::null(),
            ptr::null(),
            ptr::null_mut(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut data_out,
        )
    };

    if ok == 0 {
        return Err(anyhow!("Windows DPAPI CryptProtectData failed"));
    }

    let bytes = unsafe {
        let slice = std::slice::from_raw_parts(data_out.pbData, data_out.cbData as usize);
        let vec = slice.to_vec();
        LocalFree(data_out.pbData as _);
        vec
    };

    Ok(format!("dpapi:{}", B64.encode(bytes)))
}

/// Decrypts a DPAPI-encrypted secret string back to UTF-8.
#[cfg(windows)]
pub fn decrypt_secret(ciphertext: &str) -> Result<String> {
    use std::ptr;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    if ciphertext.is_empty() {
        return Ok(String::new());
    }

    let encoded = ciphertext.strip_prefix("dpapi:").unwrap_or(ciphertext);
    let raw = B64
        .decode(encoded)
        .map_err(|e| anyhow!("Invalid base64 ciphertext: {e}"))?;

    let mut data_in = CRYPT_INTEGER_BLOB {
        cbData: raw.len() as u32,
        pbData: raw.as_ptr() as *mut u8,
    };
    let mut data_out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };

    let ok = unsafe {
        CryptUnprotectData(
            &mut data_in,
            ptr::null_mut(),
            ptr::null(),
            ptr::null_mut(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut data_out,
        )
    };

    if ok == 0 {
        return Err(anyhow!(
            "Windows DPAPI CryptUnprotectData failed (wrong user profile or corrupted secret)"
        ));
    }

    let bytes = unsafe {
        let slice = std::slice::from_raw_parts(data_out.pbData, data_out.cbData as usize);
        let vec = slice.to_vec();
        LocalFree(data_out.pbData as _);
        vec
    };

    String::from_utf8(bytes).map_err(|e| anyhow!("Decrypted secret is not valid UTF-8: {e}"))
}

#[cfg(not(windows))]
pub fn encrypt_secret(plaintext: &str) -> Result<String> {
    Ok(format!("b64:{}", B64.encode(plaintext.as_bytes())))
}

#[cfg(not(windows))]
pub fn decrypt_secret(ciphertext: &str) -> Result<String> {
    let encoded = ciphertext.strip_prefix("b64:").unwrap_or(ciphertext);
    let raw = B64.decode(encoded)?;
    Ok(String::from_utf8(raw)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_roundtrip() {
        let secret = "sk-test-secret-1234567890";
        let enc = encrypt_secret(secret).expect("encrypt");
        assert_ne!(enc, secret);
        assert!(!enc.contains("1234567890"));
        let dec = decrypt_secret(&enc).expect("decrypt");
        assert_eq!(dec, secret);
    }
}

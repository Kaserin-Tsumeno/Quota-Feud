use regex::Regex;
use std::sync::OnceLock;

fn query_secret_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)([?&](?:apikey|api_key|key|token|access_token|secret)=)([^&\s]+)")
            .expect("valid regex")
    })
}

fn bearer_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)(Bearer\s+)([A-Za-z0-9._\-+/=]{6,})").expect("valid regex")
    })
}

fn sk_token_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\bsk-[A-Za-z0-9_\-]{8,}\b").expect("valid regex"))
}

/// Masks secrets from URLs, error strings, and log lines.
/// Explicitly replaces any known plaintext secrets first, then applies regex sanitization.
pub fn mask_sensitive(input: &str, known_secrets: &[&str]) -> String {
    let mut out = input.to_string();
    for secret in known_secrets {
        let s = secret.trim();
        if s.len() >= 4 {
            out = out.replace(s, "***MASKED***");
        }
    }
    out = query_secret_re()
        .replace_all(&out, "${1}***MASKED***")
        .into_owned();
    out = bearer_re()
        .replace_all(&out, "${1}***MASKED***")
        .into_owned();
    out = sk_token_re().replace_all(&out, "sk-***MASKED***").into_owned();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_query_and_bearer_and_known_secrets() {
        let raw = "GET https://api.example.com/v1/balance?apikey=my_secret_999 failed with Authorization: Bearer sk-abcdef1234567890";
        let masked = mask_sensitive(raw, &["my_secret_999"]);
        assert!(!masked.contains("my_secret_999"));
        assert!(!masked.contains("sk-abcdef1234567890"));
        assert!(masked.contains("apikey=***MASKED***"));
    }
}

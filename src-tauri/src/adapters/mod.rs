pub mod custom_jsonpath;
pub mod manual;
pub mod nodes;
pub mod oneapi;

use crate::models::{AdapterSchema, Provider};
use crate::security::dpapi::decrypt_secret;
use anyhow::{anyhow, Result};
use async_trait::async_trait;
use serde_json::{Map, Value};
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct ResolvedCredentials {
    pub primary_secret: Option<String>,
    pub extra_secrets: HashMap<String, String>,
}

impl ResolvedCredentials {
    pub fn all_secrets(&self) -> Vec<&str> {
        let mut out = Vec::new();
        if let Some(ref s) = self.primary_secret {
            if !s.is_empty() {
                out.push(s.as_str());
            }
        }
        for v in self.extra_secrets.values() {
            if !v.is_empty() {
                out.push(v.as_str());
            }
        }
        out
    }
}

#[derive(Debug, Clone)]
pub struct FetchOutcome {
    pub raw_balance: f64,
    pub unit_override: Option<String>,
    pub breakdown: Value,
    pub latency_ms: i64,
    pub is_manual: bool,
}

#[async_trait]
pub trait BalanceAdapter: Send + Sync {
    fn adapter_type(&self) -> &'static str;
    fn schema(&self) -> AdapterSchema;
    async fn fetch_balance(
        &self,
        provider: &Provider,
        creds: &ResolvedCredentials,
    ) -> Result<FetchOutcome>;
}

pub fn resolve_credentials(provider: &Provider) -> Result<ResolvedCredentials> {
    let primary_secret = match provider.auth_mode.as_str() {
        "none" => None,
        "env" => {
            let var = provider.auth_env_var.trim();
            if var.is_empty() {
                None
            } else {
                std::env::var(var)
                    .ok()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
            }
        }
        "dpapi" => match provider.auth_secret_enc.as_deref() {
            Some(enc) if !enc.is_empty() => Some(decrypt_secret(enc)?),
            _ => None,
        },
        _ => None,
    };

    let mut extra_secrets = HashMap::new();
    if let Some(enc) = provider.extra_secrets_enc.as_deref() {
        if !enc.is_empty() {
            if let Ok(json_str) = decrypt_secret(enc) {
                if let Ok(map) = serde_json::from_str::<Map<String, Value>>(&json_str) {
                    for (k, v) in map {
                        if let Some(s) = v.as_str() {
                            if !s.trim().is_empty() {
                                extra_secrets.insert(k, s.trim().to_string());
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(ResolvedCredentials {
        primary_secret,
        extra_secrets,
    })
}

pub fn all_adapter_schemas() -> Vec<AdapterSchema> {
    vec![
        custom_jsonpath::CustomJsonPathAdapter.schema(),
        oneapi::OneApiAdapter.schema(),
        manual::ManualExternalAdapter.schema(),
    ]
}

pub fn get_adapter(adapter_type: &str) -> Result<Box<dyn BalanceAdapter>> {
    match adapter_type {
        "custom_jsonpath" => Ok(Box::new(custom_jsonpath::CustomJsonPathAdapter)),
        "oneapi_newapi" => Ok(Box::new(oneapi::OneApiAdapter)),
        "manual_external" => Ok(Box::new(manual::ManualExternalAdapter)),
        other => Err(anyhow!("未知适配器类型 / Unknown adapter type: {other}")),
    }
}

pub fn parse_json_f64(val: &Value) -> Option<f64> {
    if let Some(n) = val.as_f64() {
        Some(n)
    } else if let Some(i) = val.as_i64() {
        Some(i as f64)
    } else if let Some(s) = val.as_str() {
        s.trim().parse::<f64>().ok()
    } else {
        None
    }
}

use crate::core::engine::{apply_manual_balance, poll_all_providers, poll_provider};
use crate::core::formula::eval_provider_formula;
use crate::models::{LedgerQuery, ManualAdjustInput};
use crate::storage::db::Database;
use chrono::{Duration, Local};
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};

const PROTOCOL_VERSION: &str = "2024-11-05";

fn tools_schema() -> Value {
    json!([
        {
            "name": "get_balance_summary",
            "description": "Get total remaining CNY assets, today/week/month spend, FX rate, and provider health counts (never exposes secrets).",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        },
        {
            "name": "list_providers",
            "description": "List all configured providers with their latest balances, units, conversion rules, proxy modes, and periodic reset countdowns (sanitized, zero secrets).",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        },
        {
            "name": "query_ledger",
            "description": "Query historical consumption, top-up, and adjustment ledger entries with optional filters.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "provider_id": { "type": "string", "description": "Filter by provider id (optional)" },
                    "entry_type": { "type": "string", "enum": ["consume", "topup", "adjust"], "description": "Filter by entry type (optional)" },
                    "days": { "type": "integer", "description": "Look back N days from today (optional)" },
                    "search": { "type": "string", "description": "Keyword search in tag/note/provider name (optional)" },
                    "limit": { "type": "integer", "description": "Max rows to return (default 50, max 500)" }
                },
                "additionalProperties": false
            }
        },
        {
            "name": "get_spend_analytics",
            "description": "Get time-series spend & top-up trends and per-provider spend breakdown.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "granularity": { "type": "string", "enum": ["day", "week", "month"], "default": "day" },
                    "days": { "type": "integer", "default": 30 },
                    "provider_id": { "type": "string", "description": "Optional provider id filter" }
                },
                "additionalProperties": false
            }
        },
        {
            "name": "refresh_balances",
            "description": "Trigger a live balance poll for one specific provider or all enabled providers, updating snapshots and ledger.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "provider_id": { "type": "string", "description": "If omitted, refreshes all enabled providers" }
                },
                "additionalProperties": false
            }
        },
        {
            "name": "sync_provider_balance",
            "description": "Push a manual or externally fetched balance for a provider, automatically calculating delta and recording a ledger entry.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "provider_id": { "type": "string", "description": "Target provider id" },
                    "balance": { "type": "number", "description": "Latest raw balance value" },
                    "entry_type": { "type": "string", "enum": ["auto", "consume", "topup", "adjust"], "default": "auto" },
                    "tag": { "type": "string", "default": "MCP" },
                    "note": { "type": "string", "default": "" }
                },
                "required": ["provider_id", "balance"],
                "additionalProperties": false
            }
        },
        {
            "name": "preview_formula",
            "description": "Evaluate a custom conversion formula expression (variables: raw, usd_cny, factor) without saving.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "expression": { "type": "string", "description": "Math expression, e.g. (raw - 1000) / 20000 * 0.85" },
                    "raw": { "type": "number", "description": "Sample raw balance value" },
                    "factor": { "type": "number", "default": 1.0 }
                },
                "required": ["expression", "raw"],
                "additionalProperties": false
            }
        }
    ])
}

async fn call_tool(db: &Database, name: &str, args: &Value) -> Result<Value, String> {
    match name {
        "get_balance_summary" => {
            let (summary, _) = db.build_provider_views().map_err(|e| e.to_string())?;
            serde_json::to_value(summary).map_err(|e| e.to_string())
        }
        "list_providers" => {
            let (_, providers) = db.build_provider_views().map_err(|e| e.to_string())?;
            serde_json::to_value(providers).map_err(|e| e.to_string())
        }
        "query_ledger" => {
            let provider_id = args
                .get("provider_id")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let entry_type = args
                .get("entry_type")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let start_date = args.get("days").and_then(|v| v.as_i64()).map(|d| {
                (Local::now() - Duration::days(d.max(1) - 1))
                    .format("%Y-%m-%d")
                    .to_string()
            });
            let search = args
                .get("search")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let limit = args
                .get("limit")
                .and_then(|v| v.as_i64())
                .unwrap_or(50)
                .clamp(1, 500);
            let rows = db
                .query_ledger(&LedgerQuery {
                    provider_id,
                    entry_type,
                    start_date,
                    end_date: None,
                    search,
                    limit: Some(limit),
                })
                .map_err(|e| e.to_string())?;
            serde_json::to_value(rows).map_err(|e| e.to_string())
        }
        "get_spend_analytics" => {
            let granularity = args
                .get("granularity")
                .and_then(|v| v.as_str())
                .unwrap_or("day");
            let days = args
                .get("days")
                .and_then(|v| v.as_i64())
                .unwrap_or(30)
                .clamp(1, 3650);
            let provider_id = args.get("provider_id").and_then(|v| v.as_str());
            let res = db
                .get_analytics(granularity, days, provider_id)
                .map_err(|e| e.to_string())?;
            serde_json::to_value(res).map_err(|e| e.to_string())
        }
        "refresh_balances" => {
            if let Some(pid) = args
                .get("provider_id")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
            {
                let p = db
                    .get_provider(pid)
                    .map_err(|e| e.to_string())?
                    .ok_or_else(|| format!("Provider `{pid}` not found"))?;
                poll_provider(db, &p).await.map_err(|e| e.to_string())?;
            } else {
                poll_all_providers(db).await.map_err(|e| e.to_string())?;
            }
            let (summary, providers) = db.build_provider_views().map_err(|e| e.to_string())?;
            Ok(json!({ "summary": summary, "providers": providers }))
        }
        "sync_provider_balance" => {
            let provider_id = args
                .get("provider_id")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing required argument `provider_id`".to_string())?
                .to_string();
            let balance = args
                .get("balance")
                .and_then(|v| v.as_f64())
                .ok_or_else(|| "Missing required numeric argument `balance`".to_string())?;
            let entry_type = args
                .get("entry_type")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let tag = args
                .get("tag")
                .and_then(|v| v.as_str())
                .unwrap_or("MCP")
                .to_string();
            let note = args
                .get("note")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            apply_manual_balance(
                db,
                ManualAdjustInput {
                    provider_id: provider_id.clone(),
                    new_raw_balance: balance,
                    entry_type,
                    tag,
                    note,
                    source: Some("mcp".into()),
                },
            )
            .map_err(|e| e.to_string())?;
            let snap = db
                .get_latest_snapshot(&provider_id)
                .map_err(|e| e.to_string())?;
            Ok(json!({ "ok": true, "provider_id": provider_id, "latest_snapshot": snap }))
        }
        "preview_formula" => {
            let expr = args
                .get("expression")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing `expression`".to_string())?;
            let raw = args
                .get("raw")
                .and_then(|v| v.as_f64())
                .ok_or_else(|| "Missing numeric `raw`".to_string())?;
            let factor = args.get("factor").and_then(|v| v.as_f64()).unwrap_or(1.0);
            let (usd_cny, _) = db.effective_usd_cny();
            let cny = eval_provider_formula(expr, raw, usd_cny, factor).map_err(|e| e.to_string())?;
            Ok(json!({
                "ok": true,
                "cny": (cny * 10000.0).round() / 10000.0,
                "usd_cny": usd_cny,
                "raw": raw,
                "factor": factor
            }))
        }
        other => Err(format!("Unknown MCP tool: {other}")),
    }
}

pub async fn handle_rpc_request(db: &Database, req: &Value) -> Option<Value> {
    let id = req.get("id").cloned();
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

    // Notifications (no id) require no response
    if id.is_none() && method.starts_with("notifications/") {
        return None;
    }

    let id_val = id.unwrap_or(Value::Null);
    match method {
        "initialize" => Some(json!({
            "jsonrpc": "2.0",
            "id": id_val,
            "result": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {
                    "tools": { "listChanged": false }
                },
                "serverInfo": {
                    "name": "quota-feud",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }
        })),
        "ping" => Some(json!({
            "jsonrpc": "2.0",
            "id": id_val,
            "result": {}
        })),
        "tools/list" => Some(json!({
            "jsonrpc": "2.0",
            "id": id_val,
            "result": {
                "tools": tools_schema()
            }
        })),
        "tools/call" => {
            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match call_tool(db, name, &args).await {
                Ok(payload) => {
                    let text = serde_json::to_string_pretty(&payload).unwrap_or_default();
                    Some(json!({
                        "jsonrpc": "2.0",
                        "id": id_val,
                        "result": {
                            "content": [{ "type": "text", "text": text }],
                            "isError": false
                        }
                    }))
                }
                Err(err_msg) => Some(json!({
                    "jsonrpc": "2.0",
                    "id": id_val,
                    "result": {
                        "content": [{ "type": "text", "text": err_msg }],
                        "isError": true
                    }
                })),
            }
        }
        _ => Some(json!({
            "jsonrpc": "2.0",
            "id": id_val,
            "error": {
                "code": -32601,
                "message": format!("Method not found: {method}")
            }
        })),
    }
}

/// Runs a newline-delimited JSON-RPC 2.0 MCP server over stdin/stdout.
pub fn run_stdio_server(db: Database) -> i32 {
    let rt = match tokio::runtime::Runtime::new() {
        Ok(r) => r,
        Err(e) => {
            eprintln!("Failed to start runtime: {e}");
            return 1;
        }
    };

    let stdin = io::stdin();
    let mut stdout = io::stdout();

    for line in stdin.lock().lines() {
        let Ok(raw) = line else { break };
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(e) => {
                let err_resp = json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": { "code": -32700, "message": format!("Parse error: {e}") }
                });
                let _ = writeln!(stdout, "{err_resp}");
                let _ = stdout.flush();
                continue;
            }
        };

        if let Some(resp) = rt.block_on(handle_rpc_request(&db, &req)) {
            if let Ok(line_out) = serde_json::to_string(&resp) {
                let _ = writeln!(stdout, "{line_out}");
                let _ = stdout.flush();
            }
        }
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn mcp_initialize_list_and_formula_call() {
        let db = Database::open_in_memory().unwrap();

        let init = handle_rpc_request(
            &db,
            &json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
        )
        .await
        .unwrap();
        assert_eq!(init["result"]["serverInfo"]["name"], "quota-feud");

        let list = handle_rpc_request(
            &db,
            &json!({"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}),
        )
        .await
        .unwrap();
        let tools = list["result"]["tools"].as_array().unwrap();
        assert!(tools.len() >= 7);

        let calc = handle_rpc_request(
            &db,
            &json!({
                "jsonrpc":"2.0",
                "id":3,
                "method":"tools/call",
                "params":{
                    "name":"preview_formula",
                    "arguments":{"expression":"(raw - 100) * 0.5","raw":300.0}
                }
            }),
        )
        .await
        .unwrap();
        assert_eq!(calc["result"]["isError"], false);
        let text = calc["result"]["content"][0]["text"].as_str().unwrap();
        assert!(text.contains("100.0"));
    }
}

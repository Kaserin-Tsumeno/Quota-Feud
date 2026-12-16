#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use ai_balance_monitor_lib::core::engine::{
    apply_manual_balance, poll_all_providers, poll_provider,
};
use ai_balance_monitor_lib::core::mcp::run_stdio_server;
use ai_balance_monitor_lib::models::{LedgerQuery, ManualAdjustInput};
use ai_balance_monitor_lib::storage::db::Database;
use chrono::{Duration, Local};
use serde_json::json;

/// Attach to parent PowerShell/CMD console when invoked interactively for non-MCP CLI commands.
/// Skipped for `mcp` so inherited stdio pipes are never altered.
#[cfg(windows)]
fn attach_parent_console_if_cli(args: &[String]) {
    if args.len() >= 2 && args[1] != "mcp" {
        use windows_sys::Win32::System::Console::{AttachConsole, ATTACH_PARENT_PROCESS};
        unsafe {
            let _ = AttachConsole(ATTACH_PARENT_PROCESS);
        }
    }
}

#[cfg(not(windows))]
fn attach_parent_console_if_cli(_args: &[String]) {}

fn handle_cli(args: &[String]) -> Option<i32> {
    if args.len() < 2 {
        return None;
    }

    match args[1].as_str() {
        "mcp" => {
            let db = match Database::open(&Database::resolve_default_path()) {
                Ok(d) => d,
                Err(e) => {
                    eprintln!("DB open error: {e}");
                    return Some(1);
                }
            };
            Some(run_stdio_server(db))
        }
        "query" => {
            // Usage:
            //   ai-balance-monitor query --summary
            //   ai-balance-monitor query --providers
            //   ai-balance-monitor query --ledger [--provider <id>] [--type consume|topup|adjust] [--days 30] [--limit 50]
            //   ai-balance-monitor query --analytics [--granularity day|week|month] [--days 30] [--provider <id>]
            let mut mode = "summary";
            let mut provider_id: Option<String> = None;
            let mut entry_type: Option<String> = None;
            let mut granularity = "day".to_string();
            let mut days: Option<i64> = None;
            let mut limit: i64 = 50;

            let mut i = 2;
            while i < args.len() {
                match args[i].as_str() {
                    "--summary" => {
                        mode = "summary";
                        i += 1;
                    }
                    "--providers" => {
                        mode = "providers";
                        i += 1;
                    }
                    "--ledger" => {
                        mode = "ledger";
                        i += 1;
                    }
                    "--analytics" => {
                        mode = "analytics";
                        i += 1;
                    }
                    "--provider" | "-p" if i + 1 < args.len() => {
                        provider_id = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--type" | "-t" if i + 1 < args.len() => {
                        entry_type = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--granularity" | "-g" if i + 1 < args.len() => {
                        granularity = args[i + 1].clone();
                        i += 2;
                    }
                    "--days" | "-d" if i + 1 < args.len() => {
                        days = args[i + 1].parse::<i64>().ok();
                        i += 2;
                    }
                    "--limit" | "-l" if i + 1 < args.len() => {
                        limit = args[i + 1].parse::<i64>().unwrap_or(50).clamp(1, 5000);
                        i += 2;
                    }
                    _ => i += 1,
                }
            }

            let db = match Database::open(&Database::resolve_default_path()) {
                Ok(d) => d,
                Err(e) => {
                    eprintln!("DB open error: {e}");
                    return Some(1);
                }
            };

            let out = match mode {
                "summary" => db
                    .build_provider_views()
                    .and_then(|(s, _)| Ok(serde_json::to_string_pretty(&s)?)),
                "providers" => db
                    .build_provider_views()
                    .and_then(|(_, p)| Ok(serde_json::to_string_pretty(&p)?)),
                "ledger" => {
                    let start_date = days.map(|d| {
                        (Local::now() - Duration::days(d.max(1) - 1))
                            .format("%Y-%m-%d")
                            .to_string()
                    });
                    db.query_ledger(&LedgerQuery {
                        provider_id,
                        entry_type,
                        start_date,
                        end_date: None,
                        search: None,
                        limit: Some(limit),
                    })
                    .and_then(|rows| Ok(serde_json::to_string_pretty(&rows)?))
                }
                "analytics" => db
                    .get_analytics(&granularity, days.unwrap_or(30), provider_id.as_deref())
                    .and_then(|an| Ok(serde_json::to_string_pretty(&an)?)),
                _ => unreachable!(),
            };

            match out {
                Ok(json_str) => {
                    println!("{json_str}");
                    Some(0)
                }
                Err(e) => {
                    eprintln!("Query failed: {e}");
                    Some(1)
                }
            }
        }
        "refresh" => {
            let mut provider_id: Option<String> = None;
            let mut i = 2;
            while i < args.len() {
                if (args[i] == "--provider" || args[i] == "-p") && i + 1 < args.len() {
                    provider_id = Some(args[i + 1].clone());
                    i += 2;
                } else {
                    i += 1;
                }
            }
            let db = match Database::open(&Database::resolve_default_path()) {
                Ok(d) => d,
                Err(e) => {
                    eprintln!("DB open error: {e}");
                    return Some(1);
                }
            };
            let rt = tokio::runtime::Runtime::new().unwrap();
            let code = rt.block_on(async {
                if let Some(pid) = provider_id {
                    match db.get_provider(&pid) {
                        Ok(Some(p)) => {
                            if let Err(e) = poll_provider(&db, &p).await {
                                eprintln!("Refresh failed: {e}");
                                return 1;
                            }
                        }
                        Ok(None) => {
                            eprintln!("Provider `{pid}` not found");
                            return 1;
                        }
                        Err(e) => {
                            eprintln!("DB error: {e}");
                            return 1;
                        }
                    }
                } else if let Err(e) = poll_all_providers(&db).await {
                    eprintln!("Refresh all failed: {e}");
                    return 1;
                }

                match db.build_provider_views() {
                    Ok((summary, providers)) => {
                        let payload = json!({ "summary": summary, "providers": providers });
                        println!(
                            "{}",
                            serde_json::to_string_pretty(&payload).unwrap_or_default()
                        );
                        0
                    }
                    Err(e) => {
                        eprintln!("Failed to build summary: {e}");
                        1
                    }
                }
            });
            Some(code)
        }
        "sync" => {
            // Usage: ai-balance-monitor sync --provider <id> --balance 120.5 [--type auto|consume|topup|adjust] [--tag sync] [--note "..."]
            let mut provider_id = String::new();
            let mut balance: Option<f64> = None;
            let mut entry_type: Option<String> = None;
            let mut tag = "CLI同步".to_string();
            let mut note = String::new();

            let mut i = 2;
            while i < args.len() {
                match args[i].as_str() {
                    "--provider" | "-p" if i + 1 < args.len() => {
                        provider_id = args[i + 1].clone();
                        i += 2;
                    }
                    "--balance" | "-b" if i + 1 < args.len() => {
                        balance = args[i + 1].parse::<f64>().ok();
                        i += 2;
                    }
                    "--type" | "-t" if i + 1 < args.len() => {
                        entry_type = Some(args[i + 1].clone());
                        i += 2;
                    }
                    "--tag" if i + 1 < args.len() => {
                        tag = args[i + 1].clone();
                        i += 2;
                    }
                    "--note" if i + 1 < args.len() => {
                        note = args[i + 1].clone();
                        i += 2;
                    }
                    _ => i += 1,
                }
            }

            if provider_id.is_empty() || balance.is_none() {
                eprintln!(
                    "Usage: ai-balance-monitor sync --provider <id> --balance <num> [--type auto|consume|topup|adjust] [--tag <tag>] [--note <note>]"
                );
                return Some(2);
            }

            let db = match Database::open(&Database::resolve_default_path()) {
                Ok(d) => d,
                Err(e) => {
                    eprintln!("DB open error: {e}");
                    return Some(1);
                }
            };

            match apply_manual_balance(
                &db,
                ManualAdjustInput {
                    provider_id: provider_id.clone(),
                    new_raw_balance: balance.unwrap(),
                    entry_type,
                    tag,
                    note,
                    source: Some("external_script".into()),
                },
            ) {
                Ok(_) => {
                    println!("Synced provider `{provider_id}` balance successfully.");
                    Some(0)
                }
                Err(e) => {
                    eprintln!("Sync failed: {e}");
                    Some(1)
                }
            }
        }
        "test-provider" => {
            if args.len() < 3 {
                eprintln!("Usage: ai-balance-monitor test-provider <provider_id>");
                return Some(2);
            }
            let pid = &args[2];
            let db = match Database::open(&Database::resolve_default_path()) {
                Ok(d) => d,
                Err(e) => {
                    eprintln!("DB open error: {e}");
                    return Some(1);
                }
            };
            let rt = tokio::runtime::Runtime::new().unwrap();
            let code = rt.block_on(async {
                match db.get_provider(pid) {
                    Ok(Some(p)) => match poll_provider(&db, &p).await {
                        Ok(_) => {
                            if let Ok(Some(snap)) = db.get_latest_snapshot(pid) {
                                println!(
                                    "Provider `{}` => status={}, raw={:?} {}, cny={:?}, err={:?}",
                                    p.name,
                                    snap.status,
                                    snap.raw_balance,
                                    p.unit_name,
                                    snap.cny_balance,
                                    snap.error_message
                                );
                            }
                            0
                        }
                        Err(e) => {
                            eprintln!("Poll error: {e}");
                            1
                        }
                    },
                    Ok(None) => {
                        eprintln!("Provider `{pid}` not found");
                        1
                    }
                    Err(e) => {
                        eprintln!("DB error: {e}");
                        1
                    }
                }
            });
            Some(code)
        }
        _ => None,
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    attach_parent_console_if_cli(&args);
    if let Some(code) = handle_cli(&args) {
        std::process::exit(code);
    }
    ai_balance_monitor_lib::run();
}

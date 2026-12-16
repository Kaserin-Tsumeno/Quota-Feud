#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use ai_balance_monitor_lib::core::engine::{apply_manual_balance, poll_provider};
use ai_balance_monitor_lib::models::ManualAdjustInput;
use ai_balance_monitor_lib::storage::db::Database;

fn handle_cli(args: &[String]) -> Option<i32> {
    if args.len() < 2 {
        return None;
    }
    match args[1].as_str() {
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
    if let Some(code) = handle_cli(&args) {
        std::process::exit(code);
    }
    ai_balance_monitor_lib::run();
}

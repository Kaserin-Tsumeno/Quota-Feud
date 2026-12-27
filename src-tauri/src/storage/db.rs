use anyhow::Result;
use chrono::Local;
use rusqlite::{params, Connection};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

#[derive(Clone)]
pub struct Database {
    pub path: PathBuf,
    conn: Arc<Mutex<Connection>>,
}

impl Database {
    pub fn resolve_default_path() -> PathBuf {
        // Portable mode: if `portable.flag` exists next to executable, store DB under ./data/monitor.db
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                if dir.join("portable.flag").exists() {
                    let data_dir = dir.join("data");
                    let _ = std::fs::create_dir_all(&data_dir);
                    return data_dir.join("monitor.db");
                }
            }
        }
        let base = dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("AIBalanceMonitor");
        let _ = std::fs::create_dir_all(&base);
        base.join("monitor.db")
    }

    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            PRAGMA synchronous = NORMAL;
            ",
        )?;
        let db = Self {
            path: path.to_path_buf(),
            conn: Arc::new(Mutex::new(conn)),
        };
        db.migrate()?;
        db.seed_defaults()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        let db = Self {
            path: PathBuf::from(":memory:"),
            conn: Arc::new(Mutex::new(conn)),
        };
        db.migrate()?;
        Ok(db)
    }

    pub fn with_conn<F, T>(&self, f: F) -> Result<T>
    where
        F: FnOnce(&Connection) -> Result<T>,
    {
        let guard = self
            .conn
            .lock()
            .map_err(|e| anyhow::anyhow!("DB lock poisoned: {e}"))?;
        f(&guard)
    }

    fn migrate(&self) -> Result<()> {
        self.with_conn(|conn| {
            conn.execute_batch(
                "
                CREATE TABLE IF NOT EXISTS providers (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    adapter_type TEXT NOT NULL,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    base_url TEXT NOT NULL DEFAULT '',
                    fallback_urls TEXT NOT NULL DEFAULT '[]',
                    auth_mode TEXT NOT NULL DEFAULT 'env',
                    auth_env_var TEXT NOT NULL DEFAULT '',
                    auth_secret_enc TEXT,
                    extra_secrets_enc TEXT,
                    adapter_config TEXT NOT NULL DEFAULT '{}',
                    proxy_mode TEXT NOT NULL DEFAULT 'direct',
                    proxy_url TEXT NOT NULL DEFAULT '',
                    unit_name TEXT NOT NULL DEFAULT 'CNY',
                    conversion_mode TEXT NOT NULL DEFAULT 'native_cny',
                    conversion_factor REAL NOT NULL DEFAULT 1.0,
                    alert_threshold_cny REAL,
                    alert_threshold_raw REAL,
                    alert_cooldown_min INTEGER NOT NULL DEFAULT 360,
                    last_alert_at TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS balance_snapshots (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    provider_id TEXT NOT NULL,
                    fetched_at TEXT NOT NULL,
                    verified_at TEXT NOT NULL,
                    status TEXT NOT NULL,
                    raw_balance REAL,
                    cny_balance REAL,
                    fx_rate_used REAL,
                    breakdown_json TEXT NOT NULL DEFAULT '{}',
                    latency_ms INTEGER,
                    error_message TEXT,
                    FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_snapshots_provider_time
                    ON balance_snapshots(provider_id, id DESC);

                CREATE TABLE IF NOT EXISTS ledger_entries (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    provider_id TEXT NOT NULL,
                    recorded_at TEXT NOT NULL,
                    entry_type TEXT NOT NULL,
                    raw_before REAL NOT NULL,
                    raw_after REAL NOT NULL,
                    raw_delta REAL NOT NULL,
                    cny_before REAL NOT NULL,
                    cny_after REAL NOT NULL,
                    cny_delta REAL NOT NULL,
                    unit_name TEXT NOT NULL,
                    fx_rate_used REAL NOT NULL,
                    source TEXT NOT NULL DEFAULT 'auto_poll',
                    tag TEXT NOT NULL DEFAULT '',
                    note TEXT NOT NULL DEFAULT '',
                    snapshot_id INTEGER,
                    FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE CASCADE,
                    FOREIGN KEY (snapshot_id) REFERENCES balance_snapshots(id) ON DELETE SET NULL
                );

                CREATE INDEX IF NOT EXISTS idx_ledger_time
                    ON ledger_entries(recorded_at DESC);
                CREATE INDEX IF NOT EXISTS idx_ledger_provider_time
                    ON ledger_entries(provider_id, recorded_at DESC);

                CREATE TABLE IF NOT EXISTS app_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS fx_rates (
                    pair TEXT PRIMARY KEY,
                    rate REAL NOT NULL,
                    source TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                ",
            )?;
            Ok(())
        })
    }

    fn seed_defaults(&self) -> Result<()> {
        let now = Local::now().to_rfc3339();
        self.with_conn(|conn| {
            // Default settings
            let defaults = [
                ("language", "zh"),
                ("poll_interval_minutes", "5"),
                ("polling_paused", "false"),
                ("always_on_top", "true"),
                ("widget_opacity", "0.96"),
                ("widget_compact", "false"),
                ("mini_provider_id", "all"),
                ("widget_display_unit", "cny"),
                ("widget_number_format", "wan"),
                ("edge_snap", "true"),
                ("edge_auto_hide", "true"),
                ("autostart", "false"),
                ("default_proxy_url", ""),
                ("fx_mode", "auto"),
                ("manual_usd_cny", "7.25"),
                ("notifications_enabled", "true"),
            ];
            for (k, v) in defaults {
                conn.execute(
                    "INSERT OR IGNORE INTO app_settings (key, value) VALUES (?1, ?2)",
                    params![k, v],
                )?;
            }

            conn.execute(
                "INSERT OR IGNORE INTO fx_rates (pair, rate, source, updated_at) VALUES ('USD_CNY', 7.25, 'default', ?1)",
                params![&now],
            )?;

            Ok(())
        })
    }
}

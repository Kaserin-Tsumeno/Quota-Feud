# AGENT_GUIDE.md — Maintenance & Extension Manual for AI Agents

[简体中文](./AGENT_GUIDE.zh-CN.md) | **English**

> This manual is intended for AI coding agents and developers maintaining **Quota Feud**. It documents the codebase map, security invariants, generic adapter architecture, billing algorithms, and CLI sync protocol.

---

## 1. Architecture Map

- **Frontend (`src/`)**: React 18 + TypeScript + Tailwind CSS + ECharts
  - Single bundle serving two Tauri windows via `?view=widget` and `?view=dashboard`:
    - `src/components/WidgetView.tsx`: Frameless transparent floating widget (Mini Multi-Row Tile `204×116` & Standard Card `268×306`), auto edge-dock with TopMost `14px` peek handle, CNY/raw unit toggle.
    - `src/components/DashboardView.tsx`: Full analytics, ledger, provider manager, settings, and embedded Agent Guide tab.
    - `src/components/ProviderModal.tsx`: **Schema-driven** provider form. Reads `AdapterSchema` from Rust so adding new adapter parameters requires minimal or zero UI layout edits.
    - `src/components/SiteAvatar.tsx`: Displays cached website favicons with fallback to first CJK char or first 3 uppercase ASCII letters.
    - `src/i18n.ts`: Centralized `zh` / `en` UI localization dictionary.
- **Backend (`src-tauri/src/`)**: Tauri v2 + Rust + SQLite (WAL) + Windows DPAPI
  - `models.rs`: Shared IPC structs (`Provider`, `ProviderView`, `BalanceSnapshot`, `LedgerEntry`, `CycleInfo`, `AdapterSchema`, `AppSettings`).
  - `security/dpapi.rs`: Windows `CryptProtectData` / `CryptUnprotectData` wrapper.
  - `security/masker.rs`: Masks query secrets (`?apikey=...`), `Bearer` tokens, `sk-*`, and all runtime plaintext secrets.
  - `storage/db.rs` & `storage/repo.rs`: SQLite WAL migrations (zero pre-seeded third-party websites), CRUD, and aggregation queries.
  - `adapters/`: `BalanceAdapter` trait registry (`mod.rs`) with three generic protocol adapters:
    - `custom_jsonpath.rs`: Universal REST + JSONPath + multi-node failover adapter.
    - `oneapi.rs`: Generic One-API / New-API adapter (Plan A `/v1/dashboard/billing` + Plan B `/api/user/self` fallback).
    - `manual.rs`: Manual tracking / external script / CLI sync adapter.
  - `core/http_client.rs`: Per-provider proxy client (`direct` / `system` via WinINet registry / `custom`).
  - `core/converter.rs` & `core/formula.rs`: Currency conversion (`native_cny`, `divide_by`, `multiply_fixed`, `usd_live_discount`, `custom_formula`, `points_only`), safe recursive-descent math expression evaluator (zero `eval`), and live FX fetcher.
  - `core/mcp.rs`: Built-in local Stdio MCP server (JSON-RPC 2.0, `2024-11-05`) exposing 7 sanitized read/write tools.
  - `core/periodic.rs`: Dual billing algorithms (`balance` vs `periodic`: `monthly_day`, `calendar_month`, `daily`, `weekly`, `interval_days`).
  - `core/engine.rs`: Concurrent polling, diff-based ledger recording, periodic auto-reset/grant, low-balance alert cooldown.
  - `core/favicon.rs`: Generic favicon fetcher cached as base64 data URI in `app_settings`.
  - `core/exporter.rs`: UTF-8 BOM CSV & native `.xlsx` exporter.
  - `lib.rs` & `main.rs`: Tauri IPC commands, system tray (left-click toggles/reveals widget, right-click opens menu), scheduler, and headless CLI entry (`sync` / `test-provider`).

---

## 2. Security & Privacy Invariants (MUST FOLLOW)

1. **No hardcoded websites or personal data in source control**:
   - Never seed third-party site URLs, personal relay domains, personal proxy ports, or personal env var names in `db.rs` or adapters.
   - `.gitignore` excludes `*.db`, `data/`, `portable.flag`, and `.env*`.
2. **Never persist plaintext secrets or log API keys**:
   - Prefer `auth_mode = "env"` (only the variable name is stored).
   - UI-entered keys must go through `security::dpapi::encrypt_secret`.
   - Additional sensitive adapter parameters must set `is_secret: true` in `ConfigFieldSchema` so they are encrypted inside `extra_secrets_enc`.
3. **Sanitize all errors before returning or storing**:
   - Always run `security::masker::mask_sensitive(&err, &creds.all_secrets())` before storing into `balance_snapshots.error_message`.
4. **Never zero out balances on transient network failures**:
   - Record `raw_balance: None` on fetch errors so the diff engine compares against the last valid snapshot upon recovery.

---

## 3. Adding a New Protocol Adapter (3 Steps)

When `custom_jsonpath` is insufficient for a generic protocol's custom authentication or pagination:

1. Create `src-tauri/src/adapters/<protocol>.rs` implementing `BalanceAdapter`:
   - `adapter_type(&self) -> &'static str`
   - `schema(&self) -> AdapterSchema` (declare `ConfigFieldSchema` entries for automatic UI rendering)
   - `async fn fetch_balance(&self, provider: &Provider, creds: &ResolvedCredentials) -> Result<FetchOutcome>`
   - Build HTTP clients via `crate::core::http_client::build_client(&provider.proxy_mode, &provider.proxy_url, 15)?`.
2. Register in `src-tauri/src/adapters/mod.rs`:
   - Add `pub mod <protocol>;`
   - Append `<protocol>::YourAdapter.schema()` to `all_adapter_schemas()`
   - Add match arm in `get_adapter()`.
3. Verify with `cargo test --manifest-path src-tauri/Cargo.toml`.

### Adding a Parameter to an Existing Adapter
Add a `ConfigFieldSchema` entry in the adapter's `schema().fields`:
- `is_secret: false` → persisted in `provider.adapter_config[key]`.
- `is_secret: true` → DPAPI-encrypted in `provider.extra_secrets_enc`, read via `creds.extra_secrets.get(key)`.

---

## 4. Billing Algorithms (`adapter_config`)

Every provider supports both algorithms via keys in `provider.adapter_config`:
- `billing_algo`: `"balance"` (default) or `"periodic"`
- `cycle_type`: `"monthly_day"` | `"calendar_month"` | `"daily"` | `"weekly"` | `"interval_days"`
- `cycle_day`: `1..31` (monthly day), `1..7` (weekday, 1=Mon), or `N` days (`interval_days`)
- `cycle_quota_raw`: numeric quota applied when entering a new cycle
- `cycle_rollover`: `"reset"` (records `adjust` entry, never inflates spend) | `"accumulate"` (records `topup`)
- Cycle watermark is stored separately in `app_settings` as `provider_cycle_key:<provider_id>`.

---

## 5. Headless CLI & Local Stdio MCP Protocol

```powershell
# Launch local Stdio MCP Server (JSON-RPC 2.0)
.\ai-balance-monitor.exe mcp

# Bidirectional CLI queries & writes
.\ai-balance-monitor.exe query --summary
.\ai-balance-monitor.exe query --providers
.\ai-balance-monitor.exe query --ledger --days 7
.\ai-balance-monitor.exe query --analytics --granularity day --days 30
.\ai-balance-monitor.exe refresh
.\ai-balance-monitor.exe sync --provider <provider_id> --balance 1200 --tag "sync" --note "update"
.\ai-balance-monitor.exe test-provider <provider_id>

# Backend unit tests
cargo test --manifest-path src-tauri/Cargo.toml

# Frontend type-check & production build
npm run build

# Full standalone Windows EXE build
npm run tauri build -- --no-bundle
```

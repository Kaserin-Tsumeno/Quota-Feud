# Quota Feud

[简体中文](./README.zh-CN.md) | **English**

A lightweight Windows desktop floating widget and ledger monitor for tracking balances, usage trends, and currency conversion across your own AI APIs, relays, or subscription accounts.

Built with **Tauri v2 (Rust) + React + TypeScript + ECharts + SQLite**. Compiles into a single standalone Windows executable (~9 MB) with zero built-in third-party websites and zero external runtime dependencies—every provider is configured freely by the user.

---

## Features

- **Floating Desktop Widget & System Tray**
  - Frameless, transparent dark glass widget with two modes:
    - **Mini Tile Mode (`204 × 116`)**: Multi-row compact card displaying total assets or any single chosen provider. Supports mouse-wheel switching and one-click toggle between CNY (`¥`) and raw units (`pts` / `USD` / `credits`).
    - **Standard Card Mode (`268 × 306`)**: Compact overview of all enabled providers with auto-fetched site favicons (falling back to first CJK character or first 3 uppercase letters).
  - **Auto Edge-Dock & TopMost Peek Handle**: Drag to the left, right, or top screen edge to snap flush without triggering Windows split-screen. Automatically tucks into a topmost `14px` glowing edge handle when the cursor leaves and slides back out on hover or click.
  - **System Tray**: Left-click toggles widget visibility or pops it out from the edge; right-click opens the menu to launch the full dashboard, refresh all providers, or exit.
- **Generic Protocol Templates (Zero Pre-Seeded Sites)**
  - **Custom HTTP + JSONPath**: Connect any REST API directly from the UI (GET/POST, Header Bearer / Custom Header / Query auth, multi-node fallback failover, RFC 9535 JSONPath extraction).
  - **Generic One-API / New-API Template**: Auto-probes Plan A (`/v1/dashboard/billing`) and falls back to Plan B (`/api/user/self` with `AccessToken` + `New-Api-User`), with automatic detection of unlimited-quota tokens.
  - **Manual / External Script / CLI Sync**: Track platforms without public balance endpoints via manual logging, custom local scripts, or headless CLI commands.
- **Two Billing Algorithms**
  - **Balance Mode**: Carry-over balance tracking for pay-as-you-go APIs; every balance delta automatically records a spend or top-up ledger entry.
  - **Periodic Reset Mode**: Supports monthly fixed day, calendar month, daily, weekly, or custom N-day cycles with reset or accumulate rollover, countdown badges, and remaining quota progress bars.
- **Flexible Currency Conversion, Dynamic Formula Engine & Per-Site Proxy Routing**
  - Per-provider conversion rules: Native CNY (`1:1`), Points Division (`raw ÷ factor`), Fixed Rate (`raw × factor`), Live `USD → CNY` × Discount Factor, **Custom Math Formula** (e.g., `raw <= 100 ? raw * 2 : 200 + (raw - 100) * 1.5`, `round(max(0, raw) * usd_cny * 0.3, 2)` with live preview), or Points-Only (excluded from CNY total).
  - Per-provider network routing: Direct, Windows System Proxy, or Custom Proxy URL.
- **Automated Ledger, Charts & Export**
  - Daily / weekly / monthly ECharts trend graphs and provider spend breakdown.
  - One-click export to **CSV (UTF-8 BOM)** or native **Excel (`.xlsx`)**.
  - Low-balance Windows toast notifications with configurable cooldown, plus Windows autostart toggle.
- **Local-First Privacy & Security**
  - **Environment Variable First**: Stores only the variable name in SQLite; key values never touch disk.
  - **Windows DPAPI Encryption**: Secrets entered in the UI are encrypted with Windows `CryptProtectData` bound to the current Windows user profile.
  - **Full-Chain Secret Masking**: Automatically strips query secrets (`?apikey=...`), `Bearer` tokens, and runtime keys from all error messages and snapshots.
- **Bilingual Interface**: Instant switching between **简体中文 (额坞充图)** and **English (Quota Feud)**.

---

## Quick Start

### Option 1: Run the Standalone Executable
1. Download or build `ai-balance-monitor.exe` (Windows 10/11 with Edge WebView2 Runtime, built into Windows 11).
2. Double-click to launch the floating widget and system tray icon.
3. Right-click the tray icon → **Open Full Dashboard** → click **Add Provider** to configure your own endpoints, keys, proxies, conversion rules, or periodic schedules.

> **Portable Mode**: Create an empty file named `portable.flag` beside the `.exe` to store the SQLite database at `./data/monitor.db` instead of `%LOCALAPPDATA%\AIBalanceMonitor\monitor.db`.

### Option 2: Build from Source

**Prerequisites**: Node.js 20+, Rust (MSVC toolchain), and Visual Studio C++ Build Tools (Windows).

```powershell
# 1. Install frontend dependencies
npm install

# 2. Run backend unit tests
cargo test --manifest-path src-tauri/Cargo.toml

# 3. Run in development mode with hot reload
npm run tauri dev

# 4. Build standalone Release EXE
npm run tauri build -- --no-bundle
```

The compiled executable is generated at:
`src-tauri/target/release/ai-balance-monitor.exe`

---

## External Agent Integration (Local Stdio MCP & CLI)

### Built-in Local MCP Server (Stdio)
Connect **Quota Feud** directly to any MCP-compatible AI client (Antigravity, Claude Desktop, Cursor, etc.) without opening network ports or exposing API keys:

```json
{
  "mcpServers": {
    "quota-feud": {
      "command": "C:\\path\\to\\ai-balance-monitor.exe",
      "args": ["mcp"]
    }
  }
}
```

Available MCP tools: `get_balance_summary`, `list_providers`, `query_ledger`, `get_spend_analytics`, `refresh_balances`, `sync_provider_balance`, and `preview_formula`.

### Bidirectional CLI Commands

```powershell
# Query summary, providers (sanitized), ledger, or spend analytics as JSON
.\ai-balance-monitor.exe query --summary
.\ai-balance-monitor.exe query --providers
.\ai-balance-monitor.exe query --ledger --days 7 --limit 50
.\ai-balance-monitor.exe query --analytics --granularity day --days 30

# Refresh one or all enabled providers live
.\ai-balance-monitor.exe refresh
.\ai-balance-monitor.exe refresh --provider <provider_id>

# Push a new balance update and automatically calculate delta + ledger entry
.\ai-balance-monitor.exe sync --provider <provider_id> --balance 1200 --tag "Sync" --note "Monthly update"

# Test a configured provider with masked output
.\ai-balance-monitor.exe test-provider <provider_id>
```

---

## Developer & AI Agent Documentation

Architecture notes, adapter extension recipes, and security invariants for developers and AI agents are stored in:
- English: [docs/agent/AGENT_GUIDE.md](./docs/agent/AGENT_GUIDE.md)
- 简体中文: [docs/agent/AGENT_GUIDE.zh-CN.md](./docs/agent/AGENT_GUIDE.zh-CN.md)

## License

[MIT](./LICENSE)

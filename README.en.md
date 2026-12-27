<p align="center">
  <img src="./src-tauri/icons/icon.svg" width="96" height="96" alt="Quota Feud Icon" />
</p>

<h1 align="center">Quota Feud · 额坞充图</h1>

<p align="center">
  <strong>All your AI API quotas, docked at a glance.</strong><br />
  A lightweight (~11 MB) native desktop floating widget &amp; ledger monitor for Windows and macOS.
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>English</strong> · <a href="https://github.com/Kaserin-Tsumeno/Quota-Feud/releases">Releases</a> · <a href="./docs/agent/AGENT_GUIDE.md">Developer &amp; Agent Guide</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-1b1b1f?style=flat-square" alt="Windows | macOS" />
  <img src="https://img.shields.io/badge/Stack-Tauri%20v2%20%2B%20Rust%20%2B%20React-f5a524?style=flat-square&labelColor=151518" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/MCP-Local%20Stdio%20Ready-4ac26b?style=flat-square&labelColor=151518" alt="Local MCP" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-ededef?style=flat-square&labelColor=151518" alt="GPL-3.0" /></a>
</p>

---

**Quota Feud** consolidates balances, usage trends, currency conversion, and low-balance alerts across your AI APIs, relays, One-API / New-API servers, and periodic subscription accounts into a restraint charcoal-and-amber edge-docked desktop widget—complete with a built-in **local Stdio MCP server** and bidirectional **CLI**.

> **Zero Pre-Seeded Sites · Local-First**: Built with **Tauri v2 (Rust) + React + TypeScript + ECharts + SQLite**. Every provider, conversion rule, proxy route, and credential is configured freely by you and stays strictly on your machine.

## Screenshots

<p align="center">
  <img src="./docs/assets/overview-dashboard.png" width="100%" alt="Full overview dashboard with KPI strip, provider dock wall, and 30-day spend trend" />
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="./docs/assets/floating-widgets.png" width="100%" alt="Vertical dock, horizontal top dock, and compact 184x70 mini tiles" /><br />
      <strong>Three Floating Widget Forms</strong><br />
      <sub>Vertical edge dock · Top horizontal bar · Compact 184×70 mini tile with scroll switching</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="./docs/assets/multi-node-config.png" width="100%" alt="Multi-node endpoint list with per-node proxy failover" /><br />
      <strong>Multi-Node &amp; Per-Node Proxy Routing</strong><br />
      <sub>Automatic 5s failover across endpoints while remembering the last working node</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center" valign="top">
      <img src="./docs/assets/ledger-analytics.png" width="100%" alt="Automated ledger, 30-day spend/top-up trends, share donut chart, and CSV/Excel export" /><br />
      <strong>Automated Ledger &amp; Visual Analytics</strong><br />
      <sub>Automatic delta ledger entries, inline tag/note editing, and one-click CSV / Excel export</sub>
    </td>
  </tr>
</table>

---

## Key Features

- **Edge-Docked Floating Widget & System Tray**
  - **14px Amber Peek Handle with Silky Slide Animation**: Snap to left, right, or top edges. Uses cross-platform global cursor tracking + native 100Hz ease-out gliding so hovering slides out and leaving tucks back smoothly on both Windows and macOS without clicking.
  - **Three Compact Forms + Blank-Area Click Toggle**: Vertical dock (`248px`), auto-horizontal top dock, and ultra-compact mini tile (`184 × 70`) with precision trackpad/wheel debounced switching, 5-cell fuel gauges, and crimson low-balance alerts. Click blank space to toggle Dock ↔ Mini; drag `>= 5px` to move.
  - **Flexible Unit & Number Formatting**: Click any amount to toggle CNY (`¥`) vs raw units (`pts` / `credits` / `USD`). Switch between **Wan / K / Full** number formats with dynamic font-size fitting so long balances never clip.
  - **Platform-Adaptive UX**: Native OS context menu (frequent actions pinned at top), adaptive macOS traffic-light vs Windows titlebar controls, and macOS accessory mode (Dock icon only appears while the full dashboard is open).
- **Multi-Node Per-Node Proxy Failover & Generic Templates**
  - Configure multiple domains/endpoints per site (e.g., domestic direct `.cn` + proxied global `.com`) with individual proxy policies (`Inherit` / `Direct` / `System Proxy` / `Custom Proxy`), 5s connect timeout, and last-working-node memory.
  - Native system proxy detection on both Windows and macOS (`scutil --proxy`).
  - **Custom HTTP + JSONPath** (RFC 9535), **One-API / New-API Auto-Fallback**, **Manual / Periodic Reset / CLI Sync**, and a **Dynamic Math Formula Engine** (`raw`, `usd_cny`, `factor`, ternaries, `min/max/round/clamp/if`) with live preview.
  - Custom provider icons via auto-fetch, local image upload, or URL.
- **Local-First Security, MCP & CLI**
  - Environment-variable-first credentials, Windows DPAPI local encryption, and full-chain secret masking.
  - Built-in local **Stdio MCP Server** (`get_balance_summary`, `list_providers`, `query_ledger`, `get_spend_analytics`, `refresh_balances`, `sync_provider_balance`, `preview_formula`) and JSON CLI.
  - Bilingual UI: instant switch between **简体中文 (额坞充图)** and **English (Quota Feud)**.

---

## Quick Start

### Option 1: Download Prebuilt Binary (Recommended)
1. Download the latest build from [**GitHub Releases**](https://github.com/Kaserin-Tsumeno/Quota-Feud/releases):
   - **Windows 10/11**: Run the standalone `.exe` or installer.
   - **macOS (Apple Silicon)**: Unzip and move `Quota Feud.app` into `/Applications`.
2. Click the expand icon (`⤢`) on the widget or right-click → **Open Dashboard** → **Add Provider** to configure your endpoints and conversion rules.

> **Windows Portable Mode**: Create an empty `portable.flag` beside the `.exe` to keep the database at `./data/monitor.db`.

<details>
<summary><strong>Option 2: Build from Source</strong></summary>

**Prerequisites**: Node.js 20+, Rust toolchain (Visual Studio C++ Build Tools on Windows; Xcode Command Line Tools on macOS).

```bash
npm install
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri dev

# Windows standalone release EXE
npm run tauri build -- --no-bundle

# macOS standalone .app bundle
npm run tauri build -- --bundles app
```

</details>

---

## External Agent Integration (Local Stdio MCP & CLI)

```json
{
  "mcpServers": {
    "quota-feud": {
      "command": "/path/to/ai-balance-monitor",
      "args": ["mcp"]
    }
  }
}
```

<details>
<summary><strong>Bidirectional CLI Commands</strong></summary>

```bash
ai-balance-monitor query --summary
ai-balance-monitor query --providers
ai-balance-monitor query --ledger --days 7 --limit 50
ai-balance-monitor query --analytics --granularity day --days 30
ai-balance-monitor refresh
ai-balance-monitor sync --provider <provider_id> --balance 1200 --tag "Sync" --note "Monthly update"
ai-balance-monitor test-provider <provider_id>
```

</details>

---

## Documentation & License

- Architecture & adapter guide: [docs/agent/AGENT_GUIDE.md](./docs/agent/AGENT_GUIDE.md) · [简体中文](./docs/agent/AGENT_GUIDE.zh-CN.md)
- **License**: [GNU General Public License v3.0 (GPL-3.0)](./LICENSE)
  > Note: Commits and releases up to `v1.1.0-mit` remain available under the original MIT License.

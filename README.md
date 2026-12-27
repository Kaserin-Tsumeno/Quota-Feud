<p align="center">
  <img src="./src-tauri/icons/icon.svg" width="96" height="96" alt="额坞充图 · Quota Feud 图标" />
</p>

<h1 align="center">额坞充图 · Quota Feud</h1>

<p align="center">
  <strong>多平台 AI 额度，一眼落坞。</strong><br />
  面向 Windows 与 macOS 的轻量原生桌面浮窗与余额账单监控工具（约 11 MB）。
</p>

<p align="center">
  <strong>简体中文</strong> · <a href="./README.en.md">English</a> · <a href="https://github.com/Kaserin-Tsumeno/Quota-Feud/releases">下载安装包 (Releases)</a> · <a href="./docs/agent/AGENT_GUIDE.zh-CN.md">开发者与 Agent 手册</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-1b1b1f?style=flat-square" alt="Windows | macOS" />
  <img src="https://img.shields.io/badge/Stack-Tauri%20v2%20%2B%20Rust%20%2B%20React-f5a524?style=flat-square&labelColor=151518" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/MCP-Local%20Stdio%20Ready-4ac26b?style=flat-square&labelColor=151518" alt="Local MCP" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-ededef?style=flat-square&labelColor=151518" alt="GPL-3.0" /></a>
</p>

---

**额坞充图（Quota Feud）** 将散落在各处的 AI API、中转站、One-API / New-API 及周期订阅包额度收拢到一个炭黑琥珀风的桌面边缘浮窗中：实时折算人民币、5 格电量直观读数、低额自动标红、多节点独立代理防断流，并内置本地 **Stdio MCP Server** 与双向 **CLI**。

> **零内置站点 · 完全本地优先**：软件不预置任何第三方网站或云端服务，全部站点、换算公式与密钥均由用户自由配置并仅保留在本机。

## 界面一览

<p align="center">
  <img src="./docs/assets/overview-dashboard.png" width="100%" alt="完整桌面总览面板：顶部 KPI 汇总、站点停靠墙与近 30 天消耗趋势" />
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="./docs/assets/floating-widgets.png" width="100%" alt="竖排停靠栏、贴顶横排与 184×70 迷你方块浮窗" /><br />
      <strong>三态悬浮小组件</strong><br />
      <sub>贴左右竖排 · 贴顶自动横排 · 184×70 迷你方块（滚轮切站 / 低额标红）</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="./docs/assets/multi-node-config.png" width="100%" alt="同站多节点列表与单节点独立代理策略配置" /><br />
      <strong>多节点 + 单节点独立代理</strong><br />
      <sub>同站挂代理 .cn 不通时自动切 .com 并记忆优先线路</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center" valign="top">
      <img src="./docs/assets/ledger-analytics.png" width="100%" alt="账单流水、近 30 天消耗充值趋势、按站点占比环形图与 Excel/CSV 导出" /><br />
      <strong>自动差额记账与可视化趋势</strong><br />
      <sub>每次轮询自动记录消耗与充值流水，支持行内备注编辑与 CSV / Excel 一键导出</sub>
    </td>
  </tr>
</table>

---

## 核心特性

### 1. 贴边隐身浮窗与三形态自由切换
- **14px 琥珀拉手 · 丝滑磁吸滑轨**：拖向屏幕左、右、顶部边缘自动吸附；光标移开后自动缩进边缘只留 `14px` 发光拉手，鼠标靠近即刻无点击平滑滑出（通过跨平台全局物理光标追踪实现，Windows 与 macOS 均无需点击聚焦）。
- **三形态轻点即切**：
  - **竖排停靠栏（`248px`）** 与 **贴顶自动横排**：总资产 + 今日/本月消耗 + 全部站点图标与 **5 格电量条**；右下角斜向放大按钮（`⤢`）一键呼出完整面板。
  - **迷你方块（`184 × 70`）**：滚轮或触控板轻滑即可单站轮询（内置触控板防连跳累加防抖），余额低于阈值时电量格与数字同步标红。
  - **空白轻点互切**：列表模式轻点空白区切迷你模式，迷你模式轻点空白区展回列表模式；按住拖动则自由移动窗口。
- **数字格式与防截断缩放**：点按金额可在 **人民币 (`¥`)** 与 **原始点数/原币 (`pts` / `credits` / `USD`)** 间切换；右键菜单与设置页支持按 **万缩写 / K 缩写 / 完整数字** 切换，并自动按字宽微调字号，杜绝截断。
- **系统原生菜单与平台适配**：右键采用系统原生弹出菜单（高频项「立即刷新 / 打开完整面板 / 隐藏浮窗」置顶）；主面板标题栏自动适配平台（macOS 左上红黄绿圆点 + 仅开面板时显示程序坞图标，Windows 右上三键 + 托盘常驻）。

### 2. 多节点独立代理与通用免编译接入
- **同站多节点故障转移**：单个站点可配置多条接口域名（如国内 `.cn` 直连 + 海外 `.com` 代理），每个节点支持独立代理策略（跟随站点 / 直连 / 系统代理 / 自定义代理），单节点连接超时 5 秒自动切下一条并**记住上次成功节点**。
- **跨平台系统代理读取**：Windows 自动识别系统代理设置，macOS 自动解析 `scutil --proxy`。
- **三大通用协议模板（零硬编码）**：
  - **通用 HTTP + JSONPath**：界面内直接配 GET/POST、Header/Query 鉴权与 RFC 9535 JSONPath 路径，任意 REST API 30 秒接入。
  - **通用 One-API / New-API 模板**：自动探测 `/v1/dashboard/billing`，遇阻或无限额度令牌时自动回退 `/api/user/self`（`AccessToken` + `New-Api-User`）。
  - **手动记账 / 周期订阅 / CLI 同步**：支持按月/周/日/每 N 天定期重置或结转，浮窗内可直接点「记一笔」校准。
- **动态数学公式引擎**：除原生人民币、积分除法、固定汇率、实时 `USD/CNY` 汇率外，支持直接写阶梯/三元公式（如 `raw <= 100 ? raw * 2 : 200 + (raw - 100) * 1.5`、`round(max(0, raw) * usd_cny * 0.3, 2)`）并带实时试算。
- **站点图标自定义**：自动按 One-API 站长 Logo → HTML 声明图标 → `/favicon` 抓取，也可手动上传本地图片或粘贴 URL 覆盖。

### 3. 本地隐私与外部 AI Agent 双向接入
- **隐私零上传**：数据库与密钥完全保留在本地 SQLite（支持环境变量读取零落盘、Windows DPAPI 本地加密、全链路日志与报错脱敏）。
- **内置本地 Stdio MCP Server**：无需开放端口、不暴露密钥，即可接给 Antigravity / Claude Desktop / Cursor 查询余额、分析消耗、同步站点或试算公式。
- **双向命令行（CLI）**：支持 `query` / `refresh` / `sync` / `test-provider` 脚本化调用。

---

## 快速上手

### 方式一：直接下载免安装版（推荐）
1. 前往 [**GitHub Releases**](https://github.com/Kaserin-Tsumeno/Quota-Feud/releases) 下载对应平台产物：
   - **Windows 10 / 11**：下载独立 `.exe`（或安装版）双击运行即可；
   - **macOS (Apple Silicon)**：下载 `.zip` 解压后将 `Quota Feud.app` 拖入「应用程序」运行。
2. 启动后浮窗默认出现在桌面（同时驻留系统托盘 / macOS 菜单栏）。
3. 点击浮窗右下角放大箭头（`⤢`）或右键 → **打开完整面板** → **新增站点**，选择协议模板、填好节点与换算规则，测试通过后保存即可。

> **Windows 便携模式**：在 `.exe` 同目录新建空文件 `portable.flag`，数据库将保存在 `./data/monitor.db`（默认位于 `%LOCALAPPDATA%\AIBalanceMonitor\monitor.db`；macOS 默认位于 `~/Library/Application Support/AIBalanceMonitor/monitor.db`）。

<details>
<summary><strong>方式二：从源码编译（开发者）</strong></summary>

**环境要求**：Node.js 20+、Rust 工具链（Windows 需 Visual Studio C++ Build Tools，macOS 需 Xcode Command Line Tools）。

```bash
# 1. 安装前端依赖
npm install

# 2. 运行后端单元测试
cargo test --manifest-path src-tauri/Cargo.toml

# 3. 启动热更新开发模式
npm run tauri dev

# 4a. Windows 编译独立绿色单文件 EXE
npm run tauri build -- --no-bundle

# 4b. macOS 编译独立 .app 应用包
npm run tauri build -- --bundles app
```

- Windows 编译产物：`src-tauri/target/release/ai-balance-monitor.exe`
- macOS 编译产物：`src-tauri/target/release/bundle/macos/Quota Feud.app`

</details>

---

## 接入外部 AI Agent（本地 Stdio MCP 与 CLI）

在 Antigravity / Claude Desktop / Cursor 的 MCP 配置中添加（软件「设置 → 外部 Agent 接入」支持一键复制本机真实路径）：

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

内置 MCP 工具：`get_balance_summary`、`list_providers`、`query_ledger`、`get_spend_analytics`、`refresh_balances`、`sync_provider_balance`、`preview_formula`。

<details>
<summary><strong>常用双向 CLI 命令示例</strong></summary>

```bash
# 以 JSON 查询汇总、站点（已脱敏）、账单流水或消耗趋势
ai-balance-monitor query --summary
ai-balance-monitor query --providers
ai-balance-monitor query --ledger --days 7 --limit 50
ai-balance-monitor query --analytics --granularity day --days 30

# 立即刷新全部或单个站点
ai-balance-monitor refresh
ai-balance-monitor refresh --provider <provider_id>

# 推送最新余额并自动计算差额入账
ai-balance-monitor sync --provider <provider_id> --balance 1200 --tag "同步" --note "月度更新"

# 脱敏测试指定站点连通性
ai-balance-monitor test-provider <provider_id>
```

</details>

---

## 开发者文档与开源协议

- 架构说明、适配器扩展与安全边界：[docs/agent/AGENT_GUIDE.zh-CN.md](./docs/agent/AGENT_GUIDE.zh-CN.md) · [English Guide](./docs/agent/AGENT_GUIDE.md)
- **开源协议**：[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)
  > 说明：切换协议之前的历史提交（`v1.1.0-mit` 及更早版本）仍按原 MIT 协议保留；自界面重构新版起统一遵循 **GPL-3.0**。

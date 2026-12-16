# 额坞充图 (Quota Feud)

**简体中文** | [English](./README.md)

一款面向 Windows 的轻量级桌面悬浮小组件与余额账单管理工具，支持多平台 API / 中转站 / 订阅额度的实时监控、人民币统一换算、自动记录消耗流水、周期额度重置与可视化图表分析。

基于 **Tauri v2 (Rust) + React + TypeScript + ECharts + SQLite** 开发，可编译为约 **9 MB** 的独立单文件绿色 EXE。软件**不内置任何第三方网站或预设账号**，全部站点与规则均由用户按需自由添加。

---

## 核心功能

- **桌面悬浮小组件 + 系统托盘**
  - 无边框暗色玻璃态真圆角浮窗，支持两种形态自由切换：
    - **简易多排小方块（`204 × 116`）**：可只盯某一个指定接口或总资产，支持鼠标滚轮切换站点、一键在 **人民币 (`¥`)** 与 **原始点数/原币 (`pts` / `USD` / `credits`)** 间切换。
    - **标准卡片视图（`268 × 306`）**：同时展示所有启用站点，自动抓取网站 Favicon 作为图标（抓取失败自动回退为中文首字或英文前 3 个大写字母徽章）。
  - **自动贴边与常驻拉手**：拖动到屏幕左、右、上边缘自动零缝隙吸附（不会触发 Windows 分屏），鼠标移开后自动缩进屏幕边缘并保留置顶的 `14px` 青色发光拉手，悬停或点击即可滑出。
  - **系统托盘交互**：左键单击托盘图标直接显示/隐藏悬浮窗（贴边收起时单击立即弹出）；右键打开菜单进入完整账单面板、立即刷新或退出。
- **三大通用协议模板（零内置网站，完全自由配置）**
  - **通用 HTTP + JSONPath**：无需改代码，在界面中直接配置 URL、主/备节点故障转移、GET/POST、请求头/Query 鉴权与 RFC 9535 JSONPath 提取即可接入任意 REST API。
  - **通用 One-API / New-API 协议模板**：优先探测方案 A（`/v1/dashboard/billing`），遇到关闭账单接口或「无限额度」令牌时自动回退方案 B（`/api/user/self` + 系统访问令牌 + `New-Api-User`）。
  - **手动记账 / 外部脚本 / CLI 同步模板**：适用于暂无公开余额接口的订阅或团队平台，支持界面记账、配置本地外部脚本或通过命令行推送余额。
- **双计费与更新算法**
  - **余额法**：适用于按量充值型 API，余额长期结转，每次轮询自动按差额记录消耗/充值流水。
  - **周期更新法**：适用于定期重置/发放额度的订阅或团队包，支持**每月指定日、自然月 1 日、自然日、每周指定日、每 N 天** 5 种周期，支持到期重置或叠加结转，并在面板展示倒计时标签与剩余额度进度条。
- **灵活换算规则、免编译数学公式引擎与单站点代理分流**
  - 每个站点独立配置换算方式：原生 CNY (`1:1`)、积分除法 (`原始 ÷ 系数`)、固定单价 (`原始 × 系数`)、实时 USD/CNY 汇率 × 折扣系数、**自定义数学公式**（支持阶梯计价、三元条件 `? :`、`min/max/round/clamp/if` 等并带实时试算预览）、以及「仅记录点数（不折合人民币）」。
  - 每个站点独立选择网络策略：**直连** / **跟随 Windows 系统代理** / **自定义代理地址**。
- **自动账单、图表分析与导出**
  - 内置 ECharts 按天 / 按周 / 按月消耗与充值趋势图及按站点占比环形图；
  - 一键导出带 UTF-8 BOM 的 **CSV** 或原生 **Excel (`.xlsx`)** 账单；
  - 支持每个站点独立低余额预警阈值（Windows 系统原生通知 + 冷却防刷屏）与开机自启开关。
- **本地安全与隐私设计**
  - **环境变量优先**：配置环境变量模式时，数据库仅记录变量名，密钥本身绝不落盘。
  - **Windows DPAPI 加密**：界面中填写的密钥使用 Windows 原生 `CryptProtectData` 加密，绑定当前系统用户账户。
  - **全链路脱敏**：自动过滤 URL Query（如 `?apikey=...`）、`Authorization: Bearer` 及运行期密钥，绝不写入报错信息或日志。
- **中英双语界面**：支持在软件内一键切换 **简体中文（额坞充图）** 与 **English（Quota Feud）**。

---

## 快速上手

### 方式一：直接运行单文件 EXE
1. 下载或编译生成 `ai-balance-monitor.exe`（Windows 11 开箱即用，Windows 10 需系统已安装 Edge WebView2 运行时）。
2. 双击启动，桌面出现悬浮小组件，系统托盘同步驻留图标。
3. **右键托盘图标 → 打开完整账单面板 → 新增站点**，自由选择通用协议模板并配置密钥、换算规则、代理策略或周期更新规则，点击「测试连接」验证后保存即可。

> **便携模式**：在 `.exe` 同目录新建空文件 `portable.flag`，数据库将自动保存在 `./data/monitor.db`（默认存放在 `%LOCALAPPDATA%\AIBalanceMonitor\monitor.db`）。

### 方式二：从源码编译

**环境要求**：Node.js 20+、Rust（MSVC 工具链）与 Visual Studio C++ Build Tools。

```powershell
# 1. 安装前端依赖
npm install

# 2. 运行后端单元测试
cargo test --manifest-path src-tauri/Cargo.toml

# 3. 启动热更新开发模式
npm run tauri dev

# 4. 编译独立单文件 Release EXE
npm run tauri build -- --no-bundle
```

编译产物位于：`src-tauri/target/release/ai-balance-monitor.exe`

---

## 外部 Agent 双向读写（本地 Stdio MCP 与 CLI）

### 内置本地 MCP Server（Stdio）
无需开放任何网络端口，也不会暴露任何 API Key，直接将以下配置加入 Antigravity / Claude Desktop / Cursor 的 MCP 配置中，即可让 AI 实时查询余额、分析消耗趋势或推送同步数据（软件「系统设置」页支持一键复制带真实路径的配置）：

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

内置 MCP 工具：`get_balance_summary`、`list_providers`、`query_ledger`、`get_spend_analytics`、`refresh_balances`、`sync_provider_balance`、`preview_formula`。

### 双向 CLI 命令

```powershell
# 以 JSON 输出总资产摘要、脱敏站点列表、历史流水或消费统计
.\ai-balance-monitor.exe query --summary
.\ai-balance-monitor.exe query --providers
.\ai-balance-monitor.exe query --ledger --days 7 --limit 50
.\ai-balance-monitor.exe query --analytics --granularity day --days 30

# 立即刷新全部或单个站点并输出 JSON 摘要
.\ai-balance-monitor.exe refresh
.\ai-balance-monitor.exe refresh --provider <站点ID>

# 推送最新余额（自动计算差额并写入流水）
.\ai-balance-monitor.exe sync --provider <站点ID> --balance 1200 --tag "脚本同步" --note "月度更新"

# 脱敏测试单个已配置站点
.\ai-balance-monitor.exe test-provider <站点ID>
```

---

## 开发者与 AI Agent 维护说明书

面向开发者与后续 AI Agent 的架构文档、适配器扩展指南与安全规范存放在独立子目录中：
- 简体中文：[docs/agent/AGENT_GUIDE.zh-CN.md](./docs/agent/AGENT_GUIDE.zh-CN.md)
- English：[docs/agent/AGENT_GUIDE.md](./docs/agent/AGENT_GUIDE.md)

## 开源协议

[MIT](./LICENSE)

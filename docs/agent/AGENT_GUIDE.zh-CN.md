# AGENT_GUIDE.zh-CN.md — AI Agent 与开发者维护扩展说明书

**简体中文** | [English](./AGENT_GUIDE.md)

> 本文档存放于 `docs/agent/` 子目录，专供后续 AI Agent 与开发者快速理解 **额坞充图 (Quota Feud)** 的目录结构、安全隐私红线、通用适配器架构、双计费算法与 CLI 同步协议。

---

## 1. 代码结构速览

- **前端（`src/`）**：React 18 + TypeScript + Tailwind CSS + ECharts
  - 同一份前端产物通过 URL 参数 `?view=widget` / `?view=dashboard` 分别驱动两个窗口：
    - `src/components/WidgetView.tsx`：无边框透明悬浮小组件（简易多排方块 `204×116` 与标准卡片 `268×306`）、自动贴边与 `14px` 置顶拉手、人民币/点数切换。
    - `src/components/DashboardView.tsx`：总览、ECharts 账单趋势、站点管理、系统设置、内置 Agent 手册视图。
    - `src/components/ProviderModal.tsx`：**Schema 驱动**配置表单——读取后端 `AdapterSchema` 动态渲染字段，给适配器加新参数通常无需改前端布局。
    - `src/components/SiteAvatar.tsx`：网站 Favicon 图标展示，抓不到时自动回退中文首字或英文前 3 个大写字母。
    - `src/i18n.ts`：中英文双语界面字典。
- **后端（`src-tauri/src/`）**：Tauri v2 + Rust + SQLite (WAL) + Windows DPAPI
  - `models.rs`：前后端共享 IPC 数据结构（`Provider`、`ProviderView`、`BalanceSnapshot`、`LedgerEntry`、`CycleInfo`、`AdapterSchema`、`AppSettings`）。
  - `security/dpapi.rs`：Windows 原生 `CryptProtectData` / `CryptUnprotectData` 加解密封装。
  - `security/masker.rs`：全链路脱敏（URL Query 密钥、Bearer Token、`sk-*` 及运行期已知密钥）。
  - `storage/db.rs` & `storage/repo.rs`：SQLite WAL 建表（不预置任何第三方站点）、CRUD 与统计查询。
  - `adapters/`：`BalanceAdapter` 注册表（`mod.rs`），仅包含 3 个完全中立的通用协议适配器：
    - `custom_jsonpath.rs`：通用 HTTP + JSONPath + 多节点故障转移适配器。
    - `oneapi.rs`：通用 One-API / New-API 协议适配器（方案 A `/v1/dashboard/billing` + 方案 B `/api/user/self` 回退）。
    - `manual.rs`：手动记账 / 外部脚本 / CLI 同步适配器。
  - `core/http_client.rs`：单站点独立代理客户端（`direct` / 读取 WinINet 注册表的 `system` / `custom`）。
  - `core/converter.rs` & `core/formula.rs`：换算引擎（`native_cny`、`divide_by`、`multiply_fixed`、`usd_live_discount`、`custom_formula`、`points_only`）、安全递归下降数学公式求值器与实时汇率拉取。
  - `core/mcp.rs`：内置本地 Stdio MCP Server（JSON-RPC 2.0，`2024-11-05`），暴露 7 个全脱敏双向读写工具。
  - `core/periodic.rs`：双计费算法（`balance` 余额法 vs `periodic` 周期更新法：每月指定日 / 自然月 / 自然日 / 每周 / 每 N 天）。
  - `core/engine.rs`：并发轮询、余额差额自动记账、周期自动重置/发放、低余额预警冷却。
  - `core/favicon.rs`：通用 Favicon 抓取与本地缓存。
  - `core/exporter.rs`：UTF-8 BOM CSV 与原生 Excel `.xlsx` 导出。
  - `lib.rs` & `main.rs`：Tauri Commands、系统托盘（左键显隐/弹出浮窗，右键菜单）、轮询调度与 CLI 入口。

---

## 2. 安全与隐私红线（修改代码时必须遵守）

1. **禁止在源码中硬编码第三方网站或个人隐私**：
   - 不在 `db.rs` 或适配器中预置具体第三方域名、个人代理端口或个人环境变量名。
   - `.gitignore` 严格忽略 `*.db`、`data/`、`portable.flag`、`.env*`。
2. **绝不明文存储或打印密钥**：
   - 优先使用 `auth_mode = "env"`（数据库仅保存环境变量名称）。
   - 界面输入的密钥必须走 `security::dpapi::encrypt_secret`，不得写入 `adapter_config`。
   - 适配器额外敏感参数必须在 `ConfigFieldSchema` 中标记 `is_secret: true`，自动加密存入 `extra_secrets_enc`。
3. **错误与日志必须经过脱敏**：
   - 写入 `balance_snapshots.error_message` 或返回前端前，必须调用 `security::masker::mask_sensitive(&err, &creds.all_secrets())`。
4. **请求失败禁止把余额归零**：
   - 异常快照的 `raw_balance` 必须写入 `None`，恢复时与最近一次有效快照对比，绝不生成虚假暴跌/暴涨账单。

---

## 3. 新增通用协议适配器（3 步法）

当 `custom_jsonpath` 无法满足某通用协议的复杂鉴权或接口逻辑时：

1. 新建 `src-tauri/src/adapters/<protocol>.rs` 并实现 `BalanceAdapter`：
   - `adapter_type(&self) -> &'static str`
   - `schema(&self) -> AdapterSchema`（声明默认参数与 `ConfigFieldSchema` 字段列表）
   - `async fn fetch_balance(&self, provider: &Provider, creds: &ResolvedCredentials) -> Result<FetchOutcome>`
   - 使用 `crate::core::http_client::build_client(&provider.proxy_mode, &provider.proxy_url, 15)?` 发起请求以继承单站点代理分流。
2. 在 `src-tauri/src/adapters/mod.rs` 注册：
   - 增加 `pub mod <protocol>;`
   - 在 `all_adapter_schemas()` 追加 `<protocol>::YourAdapter.schema()`
   - 在 `get_adapter()` 增加 `match` 分支。
3. 运行 `cargo test --manifest-path src-tauri/Cargo.toml` 验证。

### 给已有适配器追加配置参数
只需在对应适配器的 `schema().fields` 增加 `ConfigFieldSchema`：
- `is_secret: false` → 自动写入 `provider.adapter_config[key]`；
- `is_secret: true` → 自动 DPAPI 加密写入 `provider.extra_secrets_enc`，后端通过 `creds.extra_secrets.get(key)` 读取。

---

## 4. 双计费算法字段规范（`adapter_config`）

每个站点均可在 `provider.adapter_config` 中启用以下字段：
- `billing_algo`：`"balance"`（余额法，默认）或 `"periodic"`（周期更新法）
- `cycle_type`：`"monthly_day"` | `"calendar_month"` | `"daily"` | `"weekly"` | `"interval_days"`
- `cycle_day`：`1..31`（每月几号）、`1..7`（周一至周日）或间隔天数 `N`
- `cycle_quota_raw`：新周期重置或发放的原始额度
- `cycle_rollover`：`"reset"`（记为 `adjust` 周期重置，不计入消耗）| `"accumulate"`（记为 `topup` 周期发放）
- 周期水位线独立存于 `app_settings`（键名 `provider_cycle_key:<provider_id>`）。

---

## 5. 无头 CLI 双向读写与本地 Stdio MCP 协议

```powershell
# 启动本地 Stdio MCP Server（JSON-RPC 2.0）
.\ai-balance-monitor.exe mcp

# 双向 CLI 查询与同步
.\ai-balance-monitor.exe query --summary
.\ai-balance-monitor.exe query --providers
.\ai-balance-monitor.exe query --ledger --days 7
.\ai-balance-monitor.exe query --analytics --granularity day --days 30
.\ai-balance-monitor.exe refresh
.\ai-balance-monitor.exe sync --provider <站点ID> --balance 1200 --tag "脚本同步" --note "月度更新"
.\ai-balance-monitor.exe test-provider <站点ID>

# 后端单元测试
cargo test --manifest-path src-tauri/Cargo.toml

# 前端类型检查与构建
npm run build

# 打包单文件 Release EXE
npm run tauri build -- --no-bundle
```

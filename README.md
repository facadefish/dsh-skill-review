# dsh-skill-review

中文 | [English](README_en.md)

MIT · Node ≥ 24.9 · DSH 0.2.2 & 0.2.3 · GitHub Release / dshmarket

本机优先的 **DeepSeek Harness (DSH) 技能可观测性与确定性工作流** 插件及独立 CLI：
把「目录里有几十个技能，模型到底用了哪几个、为什么失败、改了描述前后效果如何」变成**可下钻的本机事实**：总览 → 技能 → 会话 → 单次实例 → 版本对照。

核心层死守 100% 纯事实（绝不黑盒打分、不调用模型总结、不改写会话日志、不联网），外围提供确定性效率动作（版本/时间窗 Diff、一键复制结构化诊断提示词、脱敏报告导出、`dsh-skills-manager` 联动与独立 CLI 审计）。

## 核心特性

- **协议级 RFC 8878 帧解码 + 并行加速**：结构化解析多帧 zstd 会话日志，杜绝载荷内嵌魔数误切，支持写入中断尾帧恢复；结合 `worker_threads` 并行与单上下文流式解压，实测 340 MB / 835 份真实会话冷索引约 **4.4 秒**（增量刷新 **< 200ms**）。
- **Node 24 原生 `node:sqlite` 派生索引（零原生依赖）**：WAL 模式 + `PRAGMA application_id`/`user_version` 自动重建 + FTS5 全文搜索，取消 400 会话硬顶，重启毫秒级就绪。
- **三大宿主原生表面（复用 `@deepseek-ai/dsh-client-ui-primitives` + 真实 `--dsw-*` 主题令牌）**：
  - **全屏精密遥测工作台**（`main` + `sidebar.panellist`）：7 视图下钻、SVG 双柱趋势与轮次泳道图、大列表虚拟滚动、`⌘K` 快速跳转、全部时间线事件码中英双语翻译。
  - **会话右侧栏实时伴随面板**（`sidebar.right.pane.tab` + SSE 推送）：聊天时实时查看当前会话的目录曝光、加载次数、失败、重复与估算 token。
  - **插件页原生配置卡**（`plugins.bundle.config`）：实时开关旁路采集、自动刷新、右侧栏与可选只读 Agent 工具，免重启即时生效。
- **确定性工作流（零黑盒评分）**：
  - **前后版本 / 时间窗对照（`#/compare`）**：并排对比触发率、失败率、重复加载与目录描述 Diff。
  - **结构化诊断提示词**：一键复制纯事实排查 Prompt（未触发 / 失败加载 / 目录与注入体积），由用户自主交由 Agent 分析。
  - **一键导出脱敏报告**：自动打码本机路径与 UUID，支持 Markdown / 静态 HTML / JSON。
- **生态底座与独立 CLI**：
  - 暴露类型化 Cordis Service（`ctx.provide('skillReview', ...)`）与开放子路径导出（`./core`、`./schema`）。
  - 可选开启只读 Agent 工具 `skill_review_facts`（默认关闭）。
  - 独立 CLI `dsh-skill-review`（`scan` / `audit` / `compare` / `prompt`），可用于本地与 CI 审计（`--fail-on-failures`）。

## 安装与更新

### 1. 在 DSH Web / Desktop 中安装（推荐）

打开 **插件 → 添加插件**（或 `dshmarket` 商店），搜索并安装 `dsh-skill-review`，启用即可。

### 2. 使用 `dsh` CLI 安装

```bash
# 安装 GitHub Release 预构建包（免构建脚本授权）
dsh plugin --profile web add https://github.com/facadefish/dsh-skill-review/releases/download/v1.0.1/dsh-skill-review-1.0.1.tgz

# 本地源码开发直连（先 npm run build）
dsh plugin --profile web add link:<本仓库绝对路径>
```

### 3. 独立 CLI 使用（离线只读审计）

从 Release 下载 tarball 后全局安装：

```bash
npm install -g ./dsh-skill-review-1.0.1.tgz
dsh-skill-review scan --json
dsh-skill-review audit --format md --out report.md
dsh-skill-review audit --format html --locale en --out report.html
dsh-skill-review audit --format json --fail-on-failures
dsh-skill-review compare --split-at 2026-11-20 --json
dsh-skill-review prompt --kind untriggered --locale zh
```

## 路由与 API

客户端 Hash 路由：

```text
#/overview
#/skills
#/skill/<技能名>
#/sessions
#/session/<会话 id>
#/instance/<会话 id>/<实例 id>
#/compare
#/compare/<技能名>
```

只读 HTTP + SSE API 前缀：`/api/dsh-skill-review`：
- 查询端点：`GET /status`、`/overview`、`/skills`、`/skill`、`/sessions`、`/session`、`/instance`、`/compare`、`/prompt`、`/report`、`/export`、`/job`、`/config`
- 实时推送：`GET /stream`（Server-Sent Events）
- 控制端点：`POST /refresh`、`POST /config`、`POST /dev/rebuild`

## 隐私与安全边界

- **会话日志严格只读**：索引器从不打开宿主会话写锁，写入口探针 `tests/guard-sessions.test.mjs` 证明对真实 `~/.dsh/sessions` 零写入。
- **DSH 宿主准入**：HTTP 路由入口调用 `connection.requestRejection(req)`；宿主拒绝的 Host/Origin 无条件 `403`，浏览器请求没有宿主会话时 `401`，本地 CLI 与显式 Bearer token 保持可用。
- **跨站拦截**：跨站 `Origin` 或 `Sec-Fetch-Site: cross-site` 在路由前直接 `403`。
- **可选 Bearer Token**：开启 `http.requireToken` 后要求 256-bit Bearer token（懒生成 `0600` 权限文件于 `<dshHome>/skill-review/token`）；内置 UI 遇 `401` 时会自动弹出令牌解锁卡片，解锁后仅存当前标签页 `sessionStorage` 并通过 `Authorization: Bearer` 透传给全部 REST、流式 SSE 与报告下载请求。
- 详细威胁模型见 [docs/privacy-and-auth.md](docs/privacy-and-auth.md)。

## 开发与验证

```bash
npm install
npm run typecheck    # TypeScript 严格检查
npm run build        # esbuild 构建 lib/* + .d.ts
npm run test:ci      # 完整门禁：typecheck + build + 146 用例 + pack:check
npm run benchmark    # 在本机真实 ~/.dsh/sessions 上运行性能基准（只读）
```

## 文档

- [docs/architecture.md](docs/architecture.md)：开放内核分层、RFC 8878 解码、SQLite 存储与不变量。
- [docs/compatibility.md](docs/compatibility.md)：DSH 0.2.2 / 0.2.3、Node 24 与目录迁移说明。
- [docs/privacy-and-auth.md](docs/privacy-and-auth.md)：鉴权矩阵与威胁模型。
- [docs/decisions/2026-11-25-observer-facts.md](docs/decisions/2026-11-25-observer-facts.md)：核心口径决策记录。

## 许可证

MIT，见 [LICENSE](LICENSE)。

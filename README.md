<p align="center">
  <img src="icon.svg" alt="dsh-skill-review 图标：柱状图与放大镜" width="96" height="96">
</p>

<h1 align="center">dsh-skill-review</h1>

<p align="center">
  <b>装了 88 个技能，模型到底用了哪几个、为什么失败、改描述前后有没有变——在本机一次看清。</b><br>
  <sub>DeepSeek Harness (DSH) 的本机优先技能遥测插件 + 独立 CLI。核心只报事实：不评分、不调模型、不改写会话日志、不联网。</sub>
</p>

<p align="center">
  <b>简体中文</b> · <a href="./README_en.md">English</a>
</p>

<p align="center">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-blue">
  <img alt="release" src="https://img.shields.io/github/v/release/facadefish/dsh-skill-review?color=success">
  <img alt="ci" src="https://github.com/facadefish/dsh-skill-review/actions/workflows/ci.yml/badge.svg">
  <img alt="node" src="https://img.shields.io/badge/node-%3E%3D24.9-339933?logo=node.js&logoColor=white">
  <img alt="dsh" src="https://img.shields.io/badge/DSH-0.2.2%20%7C%200.2.3%20%7C%200.3-4a6cf7">
  <img alt="tests" src="https://img.shields.io/badge/tests-153-blue">
</p>

<p align="center">
  <img src="docs/images/overview-dark.webp" alt="dsh-skill-review 总览页：会话数、技能数、加载次数、触发率四个 KPI，下方是按周加载趋势与技能加载排行榜" width="860">
</p>

<p align="center"><sub>总览页（1440 宽 · 深色主题）。图中为中性示例数据，不是任何人的真实会话。</sub></p>

<a id="toc"></a>

## 目录

| | | |
|:--|:--|:--|
| [为什么做这个](#why) | [功能](#features) | [快速开始](#quickstart) |
| [怎么用](#usage) | [原理](#how) | [隐私边界](#privacy) |
| [常见问题](#faq) | [已知限制](#limits) | [开发](#dev) |

<a id="why"></a>

## 为什么做这个

DSH 的技能是「按需加载」的：目录先注入上下文，模型再决定调不调。于是最常见的三个问题都没有答案——
**这个技能真的被用过吗？失败是技能的问题还是宿主的问题？我把描述改好了，效果变了吗？**

过去只能去 `~/.dsh/sessions/*.jsonl.zstd` 里翻多帧 zstd 日志，一条条数事件。

| 原来的做法 | 装上之后 |
|:--|:--|
| 手动解压、grep 多帧 zstd 日志数调用次数 | 总览页直接给会话数、技能数、加载次数、触发率，比率一律带分子分母 |
| 想知道某个技能在哪次会话失败 | 技能页 → 会话页 → 单次实例，三层下钻，每层都能看到原始事件 |
| 改完描述凭感觉判断有没有用 | 对照视图并排比触发率、失败率、重复加载与目录描述 Diff |
| 把现象描述给 Agent 分析 | 一键复制纯事实诊断 Prompt，交给 Agent 之前先自己看清 |

<a id="features"></a>

## 功能

- **协议级多帧解码 + 并行索引** — 按 RFC 8878 扫描帧头/块头，不会被载荷里内嵌的 `28 b5 2f fd` 假魔数误切，支持写入中断的残帧恢复；`worker_threads` 并行 + 单上下文流式解压。在本机 835 份真实会话（约 340 MB）上冷索引约 **4.4 秒**，增量刷新 **< 200 ms**。
- **Node 24 原生 `node:sqlite` 派生索引** — WAL + FTS5 + `PRAGMA application_id` / `user_version`，零原生依赖、无 400 会话硬顶、重启毫秒级就绪；schema 变更时整库重建，不做跨版本迁移。
- **三个宿主原生表面** — 全屏遥测工作台（`main` + `sidebar.panellist`，7 个下钻视图、SVG 趋势与泳道、虚拟滚动、`⌘K` 跳转）、会话右侧栏实时伴随面板（`sidebar.right.pane.tab` + SSE）、插件页原生配置卡（`plugins.bundle.config`，改配置免重启）。
- **确定性工作流（零黑盒评分）** — 版本 / 时间窗对照、结构化诊断提示词、脱敏报告导出（Markdown / 静态 HTML / JSON，自动打码本机路径与 UUID）。
- **生态底座与独立 CLI** — 类型化 Cordis Service（`ctx.provide('skillReview', ...)`）、`./core` 与 `./schema` 子路径导出、可选只读 Agent 工具 `skill_review_facts`（默认关闭）、独立 CLI `dsh-skill-review`（`scan` / `audit` / `compare` / `prompt`，支持 `--fail-on-failures` 做 CI 门禁）。

<a id="quickstart"></a>

## 快速开始

**要求**：Node ≥ 24.9（用到原生 `node:sqlite` / `node:zlib` / `node:worker_threads`），DSH `0.2.2`、`0.2.3` 或 `0.3.x`。已按 `0.3.0-rc.4` 源码逐项审计，并通过真实 Cordis / WebServer 组合加载验证。不需要联网，不需要任何 API Key。

### 1. 在 DSH Web / Desktop 里安装（推荐）

打开 **插件 → 添加插件**（或 `dshmarket` 商店），搜索 `dsh-skill-review`，安装并启用。

### 2. 用 `dsh` CLI 安装

```bash
# GitHub Release 预构建包（免构建脚本授权）
dsh plugin --profile web add https://github.com/facadefish/dsh-skill-review/releases/download/v1.0.1/dsh-skill-review-1.0.1.tgz

# 本地源码直连（先 npm run build）
dsh plugin --profile web add link:<仓库绝对路径>
```

### 3. 独立 CLI（离线只读审计）

```bash
npm install -g ./dsh-skill-review-1.0.1.tgz   # 从 Release 下载 tarball 后
dsh-skill-review scan --json
dsh-skill-review audit --format md --out report.md
dsh-skill-review audit --format html --locale en --out report.html
dsh-skill-review audit --format json --fail-on-failures   # CI 门禁：有失败则非零退出
dsh-skill-review compare --split-at 2026-11-20 --json
dsh-skill-review prompt --kind untriggered --locale zh
```

<a id="usage"></a>

## 怎么用

装上之后打开工作台，按「总览 → 技能 → 会话 → 实例」逐层下钻；每一步都能回到上一层，也能跳到对照视图。

**1. 总览**：四个 KPI 先回答「有没有在用」。技能数、加载次数、触发率都带分子分母，分母为 0 时显示「不可获得」，不会伪造 0%。

**2. 技能列表**：8 列账本一次排序所有技能——曝光、加载、失败、触发率、注入体积。

![技能列表：8 列账本，每行一个技能，可按曝光、加载、失败、触发率与注入体积排序](docs/images/skills-dark.webp)

**3. 单技能卷宗**：8 张便签把「曝光 / 触发会话 / 加载 / 失败 / 触发率 / 注入字符 / token 估算 / 来源」摊开，下面是实例账本与协同出现的技能。

![单技能页：excel 技能在 8 个会话里曝光 30 次、加载 12 次、失败 0 次，下方是实例账本与协同出现的技能](docs/images/skill-dark.webp)

**4. 单会话编年史**：一个会话里目录注入了几次、哪一轮调用了什么、结果如何、哪里被压缩，按时间线排列。

![单会话页：18 轮、4 次技能加载、0 次失败，时间线上依次是目录注入、模型调用、结果与上下文压缩](docs/images/session-dark.webp)

**5. 单次实例**：一次调用的完整档案——触发方式（模型调用 / 用户调用）、注入字符与 token 估算、结果与证据来源。

![单实例页：一次技能调用的触发方式、注入字符、token 估算与证据档位](docs/images/instance-dark.webp)

**6. 对照视图**：给定分界点（版本号或日期），并排比较前后两段的触发率、失败率、重复加载和目录描述 Diff。

> 右侧栏伴随面板与工作台读的是同一份事实，聊天时可以直接看当前会话的曝光与加载；不需要它就在插件配置卡里关掉。

<a id="how"></a>

## 原理

```text
~/.dsh/sessions/*.jsonl.zstd   （只读，从不加写锁）
        │  RFC 8878 结构化帧扫描 + worker_threads 并行解压
        ▼
Open Skill Telemetry Schema v1   曝光 catalog · 加载 load · 实例 instance
        │
        ├── node:sqlite 派生索引（WAL + FTS5，可随时整库重建）
        ├── HTTP + SSE API  /api/dsh-skill-review/*
        └── Cordis Service · 可选只读 Agent 工具 · 独立 CLI
```

三句话概括：**事实只从会话日志里读**（曝光与加载是两种事实，绝不混用）；**索引是可丢弃的派生物**（schema 变了就重建，日志一个字都不动）；**界面只查表渲染**（API 只返回 `{ kind, source, reason, at }`，文案与着色在客户端查表，所以证据永远是稳定代码而不是中文措辞）。

接口与路由：

- 页面 Hash 路由：`#/overview`、`#/skills`、`#/skill/<技能名>`、`#/sessions`、`#/session/<会话 id>`、`#/instance/<会话 id>/<实例 id>`、`#/compare`、`#/compare/<技能名>`
- 只读 HTTP + SSE：`GET /status`、`/overview`、`/skills`、`/skill`、`/sessions`、`/session`、`/instance`、`/compare`、`/prompt`、`/report`、`/export`、`/job`、`/config`、`/stream`
- 控制端点：`POST /refresh`、`POST /config`、`POST /dev/rebuild`

<a id="privacy"></a>

## 隐私边界

- **会话日志严格只读**：索引器从不打开宿主会话写锁；`tests/guard-sessions.test.mjs` 用写探针证明对 `~/.dsh/sessions` 零写入，采集只追加到自己的数据目录。
- **宿主准入**：HTTP 路由入口先调 DSH 0.2.x 的 `connection.requestRejection(req)` 或 0.3 的 `connection.admit(req)`；宿主拒绝的 Host/Origin 无条件 `403`，浏览器请求没有宿主会话时 `401`，本地 CLI 与显式 Bearer token 仍可用。
- **跨站拦截**：跨站 `Origin` 或 `Sec-Fetch-Site: cross-site` 在路由前直接 `403`。
- **可选 Bearer Token**：开启 `http.requireToken` 后要求 256-bit token（懒生成 `0600` 文件于 `<dshHome>/skill-review/token`）；内置 UI 遇 `401` 弹解锁卡片，令牌只存当前标签页 `sessionStorage`，并通过 `Authorization: Bearer` 透传给 REST、SSE 与报告下载。
- **导出即脱敏**：报告导出自动打码本机路径与 UUID。完整威胁模型见 [docs/privacy-and-auth.md](docs/privacy-and-auth.md)。

<a id="faq"></a>

## 常见问题

**它会改我的会话日志或项目文件吗？**
不会。日志只读，索引写在 `<dshHome>/skill-review/` 下，插件从不改写会话、配置或项目文件。这条有测试守着（`tests/guard-sessions.test.mjs`）。

**需要联网或 API Key 吗？**
不需要。全部在本机完成，没有出站请求，也没有模型调用。

**数据存在哪？卸载后怎么办？**
默认 `<dshHome>/skill-review/`：`index.sqlite`（可丢弃的派生索引）、`capture/`（旁路采集的追加日志）、可选的 `token`。删掉这个目录就等于清空，会话日志不受影响。

**为什么没有「技能评分」或「优化建议」？**
因为评分不可复算，也不可证伪。这里只报事实与分子分母；要判断「该怎么改」，用一键复制的诊断 Prompt 交给 Agent，再由你自己决定。

**升级 DSH 或本插件后数据会丢吗？**
不会丢，但索引会重建。`INDEX_SCHEMA_VERSION` 变化时旧库视为不可读，下次刷新从会话日志全量重建；日志本身没被动过。

**装完没看到界面？**
先确认 DSH 版本在 `0.2.2`–`0.3.x` 范围内、bundle 已启用，然后重启宿主；仍不行就看 `GET /api/dsh-skill-review/status` 的返回。

<a id="limits"></a>

## 已知限制

- **只覆盖本机**：观测对象是本机的 DSH 会话日志，没有多机聚合、没有远端上报（这是设计选择，不是待办）。
- **宿主版本窄**：支持 DSH `0.2.2`、`0.2.3` 与 `0.3.x`（`engines.dsh` 为 `>=0.2.2-rc.1 <0.4.0-0`），`0.2.1` 及更早不再兼容。
- **macOS 未进 CI**：CI 矩阵是 `ubuntu-latest` + `windows-latest` × Node 24；macOS 预期可用（POSIX 路径一致）但未在 CI 覆盖。
- **索引不迁移**：schema 变更即全量重建，大语料首次索引有一次性成本（本机 835 份约 4.4 秒）。
- **不做判断**：不打分、不排序「哪个技能更好」、不自动改配置、不调用模型总结。
- **UI 截图与文案有滞后**：`docs/specs/` 下的视觉基线截图取自 v1.0 视觉改造评审，时间线事件码的中文翻译等后续改动可能晚于截图。

<a id="dev"></a>

## 开发

```bash
git clone https://github.com/facadefish/dsh-skill-review.git
cd dsh-skill-review
npm install
npm run typecheck    # TypeScript 严格检查
npm run build        # esbuild 构建 lib/* 与 .d.ts
npm run test:ci      # 门禁：typecheck + build + 153 用例 + pack:check
npm run benchmark    # 在本机真实 ~/.dsh/sessions 上跑只读性能基准
```

CI 矩阵：`ubuntu-latest` / `windows-latest` × Node 24，跑 `npm run test:ci`，并校验预构建 `lib/` 与源码零漂移。

文档：

- [docs/architecture.md](docs/architecture.md) — 五层数据流、模块边界、七条不变量
- [docs/compatibility.md](docs/compatibility.md) — 宿主版本范围、索引 schema、升级与发布
- [docs/privacy-and-auth.md](docs/privacy-and-auth.md) — 鉴权矩阵与威胁模型
- [docs/decisions/2026-11-25-observer-facts.md](docs/decisions/2026-11-25-observer-facts.md) — 核心口径的决策记录
- [CONTRIBUTING.md](CONTRIBUTING.md) — 提交前必读的三条与 PR 要求

<a id="license"></a>

## 许可证

MIT，见 [LICENSE](LICENSE)。

## Star History

<a href="https://star-history.com/#facadefish/dsh-skill-review&Date">
  <img src="https://api.star-history.com/svg?repos=facadefish/dsh-skill-review&type=Date" alt="dsh-skill-review Star History" width="600">
</a>

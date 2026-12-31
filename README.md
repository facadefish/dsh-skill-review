<p align="center">
  <img src="icon.svg" alt="dsh-skill-review 图标" width="96" height="96">
</p>

<h1 align="center">dsh-skill-review</h1>

<p align="center">
  <b>哪些技能有使用证据，哪些需要修复，哪些反复占用目录却值得精简排查——打开首屏就知道。</b><br>
  <sub>DeepSeek Harness (DSH) 的本机技能使用效率插件 + 独立 CLI。确定性分档、完整分子分母、可下钻证据；不打黑盒分，不自动修改技能文件。</sub>
</p>

<p align="center"><b>简体中文</b> · <a href="./README_en.md">English</a></p>

<p align="center">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-blue">
  <img alt="release" src="https://img.shields.io/github/v/release/facadefish/dsh-skill-review?color=success">
  <img alt="ci" src="https://github.com/facadefish/dsh-skill-review/actions/workflows/ci.yml/badge.svg">
  <img alt="node" src="https://img.shields.io/badge/node-%3E%3D24.9-339933?logo=node.js&logoColor=white">
  <img alt="dsh" src="https://img.shields.io/badge/DSH-0.2.2%20%7C%200.2.3%20%7C%200.3%20%7C%200.4-4a6cf7">
</p>

## 它回答什么

DSH 先把技能名称和描述注入目录，再由模型按需加载。单看调用次数，无法区分“没机会使用”和“反复出现却没人用”。本插件把当前注册表与会话日志放在一起，给出五种稳定分档：

| 分档 | 判定规则 | 应该怎么用 |
| --- | --- | --- |
| **修复 `repair`** | 有明确失败结果 | 先检查路径、权限、frontmatter 与调用策略 |
| **精简候选 `review`** | 至少在 **5 个会话**曝光，模型和用户调用都为 0 | 结合目录字符成本，决定停用、收窄或澄清描述 |
| **继续观察 `observe`** | 曝光不足 5 个会话，或只有未完成调用 | 继续收集证据，不提前下结论 |
| **未曝光 `unexposed`** | 没有目录曝光和调用 | 检查是否未进入目录；不能据此认定不需要 |
| **有使用证据 `keep`** | 有已完成调用且没有失败 | 证明确实用过，不代表永久保留 |

失败优先于其他分档。阈值在核心只有一处定义，API 同时返回规则；客户端只翻译稳定代码，不另算结论。

## 首屏与下钻

- **行动总览**：五档数量、精简候选目录字符，以及精简候选、失败修复、有使用证据、未曝光四个队列。
- **技能列表**：按行动优先级、曝光、加载、失败或目录字符排序，按分档和名称筛选。
- **单技能页**：分档原因、曝光与触发分子分母、目录成本、描述版本 Diff、失败原因和调用实例。
- **会话 / 实例**：需要复核时继续下钻到原始目录、调用与结果证据。
- **对照视图**：按日期或版本比较描述变化前后的触发与失败事实。

### 目录字符是什么

`catalogChars` 是每条目录事件中该技能 `name.length + description.length` 的累计值，相同目录重复注入也累计。它不含目录框架，不是 token，也不是确定可节省量；它用来回答“哪些零调用技能持续占用目录条目，值得优先排查”。

`registered=true` 表示技能出现在任一当前工作区注册表快照。当前注册表独有的技能也会显示为 `unexposed`，不会再因为日志里不存在而从清单消失。

## 安装

**要求**：Node ≥ 24.9，DSH `0.2.2`、`0.2.3`、`0.3.x` 或 `0.4.x`。全部在本机运行，不需要 API Key。

### DSH Web / Desktop

打开 **插件 → 添加插件**（或 `dshmarket`），搜索 `dsh-skill-review`，安装并启用。

### DSH CLI

```bash
# GitHub Release 预构建包
dsh plugin --profile web add https://github.com/facadefish/dsh-skill-review/releases/download/v1.2.0/dsh-skill-review-1.2.0.tgz

# 本地源码（先 npm run build）
dsh plugin --profile web add link:<仓库绝对路径>
```

升级后旧派生索引会自动全量重建；原始会话日志不变。

## 独立 CLI

```bash
npm install -g ./dsh-skill-review-1.2.0.tgz

dsh-skill-review scan --json
dsh-skill-review audit --format md --out report.md
dsh-skill-review audit --format html --locale en --out report.html
dsh-skill-review audit --format json --fail-on-failures
dsh-skill-review compare --split-at 2026-11-20 --json
dsh-skill-review prompt --kind untriggered --locale zh
```

`scan` 输出五档数量与精简候选目录字符；三种报告与 UI 使用同一分档。CLI 没有宿主注册表，只根据日志分档。`untriggered` 是为诊断 Prompt 保留的兼容 kind，实际输入是 `review` 档。

## 原理

```text
~/.dsh/sessions/*.jsonl.zstd   （只读） + 当前技能注册表（各 cwd 并集）
        │
        ▼
RFC 8878 多帧解码 → 曝光 / 调用 / 结果事实 → node:sqlite 派生索引
        │
        ▼
skillAggregates() + classifySkill()（唯一指标与分档出口）
        │
        ├── HTTP + SSE /api/dsh-skill-review/*
        ├── DSH 工作台 / 右侧栏 / 配置卡
        ├── Cordis Service / 可选只读 Agent 工具
        └── 独立 CLI 与脱敏报告
```

主要接口：

- 页面 Hash：`#/overview`、`#/skills`、`#/skill/<name>`、`#/sessions`、`#/session/<id>`、`#/instance/<id>/<instance>`、`#/compare`
- 数据：`GET /overview`（`summary / queues / rules`）、`/skills`、`/skill`、`/sessions`、`/session`、`/instance`、`/compare`、`/prompt`、`/report`、`/export`、`/status`
- 控制：`POST /refresh`、`POST /config`、`POST /dev/rebuild`

`INDEX_SCHEMA_VERSION = 7`。索引是可丢弃的派生物，schema 变化即重建。

## 隐私边界

- 会话日志严格只读，索引和旁路采集只写 `<dshHome>/skill-review/`。
- 宿主准入、Origin / 跨站检查与可选 Bearer token 在路由前执行。
- 默认报告和导出会脱敏本机路径与会话 UUID；原始导出必须显式 `/export?raw=1`。
- 插件运行时不调用模型、不发起外部请求、不自动改技能或项目文件。

详见 [docs/privacy-and-auth.md](docs/privacy-and-auth.md)。

## 已知限制

- 分档是公开规则的决策支持，不知道未来任务，也不证明技能内容的实际质量。
- 只覆盖本机日志和当前可取得的注册表；没有多机聚合。
- 支持 DSH `0.2.2`、`0.2.3`、`0.3.x` 与 `0.4.x`；macOS 未进 CI。
- 多个宿主实例不能共用同一数据目录写入。
- 描述 Diff 和调用证据不能证明描述变化与后续行为之间的因果关系。

## 开发

```bash
npm install
npm run typecheck
npm run build
npm run test:ci
npm run benchmark
```

文档：

- [docs/architecture.md](docs/architecture.md) — 数据流、分档契约与模块边界
- [docs/decisions/2026-12-30-skill-disposition.md](docs/decisions/2026-12-30-skill-disposition.md) — 当前产品决策与阈值
- [docs/compatibility.md](docs/compatibility.md) — 宿主兼容与索引升级
- [docs/privacy-and-auth.md](docs/privacy-and-auth.md) — 鉴权与隐私
- [CONTRIBUTING.md](CONTRIBUTING.md) — 验证和 PR 要求

## 许可证

MIT，见 [LICENSE](LICENSE)。

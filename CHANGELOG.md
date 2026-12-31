# Changelog

遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的写法，版本号遵循语义化版本。

## [1.2.0] - 2026-12-31

### Added

- **DSH 0.4 host support**: `engines.dsh` and all four `@deepseek-ai/dsh-*` peer ranges now cover `>=0.2.2-rc.1 <0.5.0-0` (the `<0.5.0-0` bound is required because the host evaluates ranges with `includePrerelease: true`, where `<0.5.0` would admit `0.5.0-rc.1`); the host release line probe recognises `0.4.x` as its own line.
- Declaration tests assert the ranges cover `0.4.0-rc.2` / `0.4.0` and reject the whole `0.5.0` prerelease line.

### Changed

- Host admission stays on the single `ctx.inject(['connection', 'connection.authentication'])` scope: DSH 0.3 resolves the dotted service name natively, DSH 0.4 normalises it to `connection:authentication` through the documented P19 compatibility layer (temporary, to be migrated before the breaking release that removes P19), and DSH 0.2.2 keeps falling back to `requestRejection`. No runtime logic change was needed for 0.4.
- `docs/compatibility.md` adds a DSH 0.4.0-rc.2 audit table; README badges, install snippets and requirements updated.

### Verified

- Against DSH `0.4.0-rc.2`: plugin loads without compatibility skipping, HTTP admission (403/401/200/503), client bundle syntax and UI mount verified; `npm run test:ci` green.

## [1.1.0] - 2026-12-15

### Added

- **DSH 0.3 host support**: `engines.dsh` and all `@deepseek-ai/*` peer ranges now cover `>=0.2.2-rc.1 <0.4.0-0`; the host release line probe recognises `0.3.x` as its own line.
- **Host admission on 0.3**: `src/host/api.ts` now prefers `connection.admit()` when `requestRejection` is absent, mapping `{ peer }` to allow and `401/403/503` to the documented error responses. `503 auth_unavailable` is no longer flattened into `403`.

### Fixed

- DSH 0.3 silently lost the host admission fence because `connection.requestRejection()` no longer exists; the plugin now falls back to `admit()` and stays fail-closed on malformed results or throws.
- `admit()` resolves `connection.authentication` through the calling fiber, so the plugin captures the Connection service from a scope that injects both `connection` and `connection.authentication`; the legacy `requestRejection` path keeps DSH 0.2.x unchanged. Verified against a real DSH 0.3 host: authenticated browser `200`, unauthenticated `401`, cross-origin `403`.

### Tests

- Added `admit()` cases to `tests/unit-auth.test.mjs`: peer allow, 401 browser vs CLI, 403, 503, malformed result, and thrown admission.

## [1.0.1] - 2026-12-14

### Fixed

- **DSH host admission for the custom HTTP route**: `src/host/api.ts` now calls `connection.requestRejection(req)` before routing. A host `403` (untrusted Host/Origin) is unconditional; a host `401` blocks browser-marked requests without a DSH host session, while local CLI calls and an explicit plugin Bearer token remain usable on DSH 0.2.2. Fail-closed on admission errors.
- `inject` now declares `connection`; the API receives the host service from `ctx.get('connection')`.

### Tests

- Added host-admission cases to `tests/unit-auth.test.mjs`: 403 unconditional, 401 browser vs CLI, token fallback, admission throw fail-closed.

## [1.0.0] - 2026-12-12

### Added

- **Open Skill Telemetry Core & Schema** (`./core`, `./schema`): harness-agnostic canonical types, runtime validator, JSON Schema, and `HarnessLogAdapter` seam.
- **RFC 8878 Structural Zstd Decoder + Worker Pool**: replaces naive magic-byte splitting with structural frame/block scanning, single-context streaming multi-frame decompression, torn-frame recovery, and `worker_threads` parallel batch decoding (~17× indexing throughput improvement on real multi-hundred-MB corpora).
- **Node 24 Native `node:sqlite` Store**: zero-native-dependency WAL + FTS5 disposable derived index with `PRAGMA application_id` / `user_version` (`SCHEMA_VERSION = 6`), removing the 400-session cap and enabling instant restart boot.
- **Precision Native DSH UI (3 Verified Host Surfaces)**:
  - Rebuilt full-screen workbench (`main` + `sidebar.panellist`) using `@deepseek-ai/dsh-client-ui-primitives` and real host `--dsw-*` tokens, SVG weekly trend & turn/skill swimlane charts, virtualized session table, `⌘K` Quick Jump palette, and fully translated timeline codes (zh/en via `locale.getLocale()`).
  - Live in-conversation Right Sidebar Companion (`sidebar.right.pane.tab` + `sidebarRightTabs`) driven by SSE `/stream`.
  - Native Plugin Settings Card (`plugins.bundle.config`) with live runtime toggles (`POST /api/dsh-skill-review/config`, no host restart required).
- **Deterministic Workflows**:
  - Side-by-side Before/After Window & Revision Comparison (`#/compare`, `GET /compare`) with merge-patch catalog replay and per-skill catalog description revision diff.
  - One-click structured Diagnostic Prompts (`GET /prompt`: untriggered, failures, catalog-budget) with untrusted-data JSON fencing and zero in-plugin LLM calls.
  - Redacted Shareable Reports (`GET /report`: Markdown, Static HTML, JSON) and default-redacted `/export` (raw export requires explicit `?raw=1`).
  - Deep-link integration with `@michengai/dsh-skills-manager` via `layout.selectPanel`.
- **Ecosystem & Distribution**:
  - Typed Cordis Service (`ctx.provide('skillReview', ...)`) and optional read-only Agent Tool `skill_review_facts` (disabled by default, DSH `output { schema, render }` compliant).
  - Standalone CLI (`dsh-skill-review scan|audit|compare|prompt`) with CI `--fail-on-failures` gate.
  - Public npm + GitHub Release prebuilt `.tgz` + `dshmarket` manifest (`dsh.manifestVersion: 1`, `engines.dsh: ">=0.2.2-rc.1 <0.3.0"`, `locale/zh.json`, `locale/en.json`, `./icon`, aggregate double-mount guard in `cordis.patch.yml`).
  - Automated GitHub Actions CI + Release workflows (`.github/workflows/ci.yml`, `.github/workflows/release.yml`), tarball + CLI + consumer `tsc` smoke check (`npm run pack:check`), and benchmark harness (`npm run benchmark`).

### Changed

- Migrated entire codebase from zero-build JS to strict TypeScript + `esbuild` prebuilt output (`lib/*` + `lib/types/**/*.d.ts`) with automated `pack:check` verification.
- Focused host compatibility on DSH `0.2.2` & `0.2.3` (dropped legacy `0.2.1` support).

## [Unreleased]

### Added

- 技能五档决策支持：`keep` / `repair` / `review` / `observe` / `unexposed`，由 `classifySkill()` 按公开阈值稳定生成；至少 5 个曝光会话且零调用才进入精简候选。
- 技能行新增 `registered`、`catalogChars` 与 `advice`，当前注册表独有技能也进入清单；宿主索引使用各 cwd 注册快照并集，首轮等待快照完成。
- 总览改为行动队列，技能列表支持分档筛选与目录成本排序；报告、CLI、Cordis Service 和只读 Agent 工具使用同一口径。
- 新增 `docs/decisions/2026-12-30-skill-disposition.md`，记录规则、边界与 GPT 方案评审。

### Fixed

- 完成 DSH `0.3.0-rc.4` 源码契约审计；入口新增 Cordis 实际读取的 Standard Schema `Config`，保留 `ConfigSchema` 兼容既有消费者，配置归一化在真实加载路径生效。
- DSH 0.3 路由显式声明 `auth: 'anonymous'`，避免 WebServer 默认的 `required` 在插件 handler 前截断本地 CLI/token 分流；`connection.admit()`、Origin 与 Bearer 检查仍在路由匹配前执行。
- 可选 `tools` 服务只通过 `ctx.get()` 读取，修复真实 Cordis 中未注入该服务时访问 `ctx.tools` 导致插件启动失败的问题。
- `index.autoRefresh` 运行时开关现在会同步启动或停止周期索引定时器，不再只修改配置值。
- 同一 cwd 的注册表刷新按请求代次提交，较晚完成的旧请求不会覆盖更新的快照。
- 采集行与流式 JSON 请求体的大小上限改为按 UTF-8 字节计算，多字节文本不再绕过 `maxLineBytes` / 64KB 限制。

- 会话列表卡片模式的「目录版本」不再渲染成一个无标签的裸数字：字段名由表头通过 `data-label` 提供，漏一列不会再悄悄发生，切语言时标签也跟着表头走。
- 总览触发率的分子改为按会话去重：以前「同一会话触发两个技能」被算两次，会出现 10 ÷ 8 = 125%；现在恒不超过 100%，与 `docs/architecture.md` §3 的规格一致。
- 技能列表的「来源」列不再对加载过的技能说「未加载过，来源未记录」：加载过但没读到目录快照时显示「来源未记录」，只有确实没加载过才说「未加载过」。
- 单技能页把「触发会话」拆成「目录内触发会话」与「触发会话（含目录外）」，与相邻的触发率同源；技能列表的同名列也标明「含目录外」。
- 采集覆盖缺失时的文案由「当时未安装插件」改为「当时未采集」：采集覆盖只能证明「早于覆盖」，不能证明「没装插件」。
- 客户端把渲染代码里的硬编码中文全部移进词表（表头、导航、空态、单位、占位符），中英各 98 键且两侧完全对齐。
- 采集补进来的用户调用现在也会生成实例，`counts` 一律由 `countInstances()` 重算：以前采集过的会话里，`userLoads` 在记录里按 `invocations` 条数算、在清单行里按实例数算，同一个会话会显示两个值，页面上也看不到这次调用。

### Tests

- 新增 6 个回归用例，并在既有路由契约用例中固定 0.3 的 `anonymous` 声明，覆盖 Standard Schema、真实 Cordis 可选服务语义、运行时定时器、注册表竞态及两处 UTF-8 字节边界。
- 使用 DSH `0.3.0-rc.4` 的真实 Cordis / WebServer 组合验证插件加载、配置归一化、本地 CLI 200、未认证浏览器 401、已认证浏览器 200 与跨站 403；Connection 使用契约桩，写入仅限 `.tmp/`。

### Documentation

- `docs/compatibility.md` 新增逐项 API、事件、manifest、客户端 surface 与会话格式审计；双语 README 更新 0.3 准入说明与验证记录。

### Changed

- `INDEX_SCHEMA_VERSION` 从 6 升为 7；`/overview` 契约改为 `summary / queues / rules`，Cordis Service 以 `getReviewCandidates()` 取代 `getUntriggered()`，Agent 工具以 `review` action 取代 `untriggered`。
- `untriggered` 诊断 Prompt kind 保留兼容名称，但只接收 `review` 档并携带目录字符；报告从遥测账本改为技能分档与精简候选。
- README 双语、架构、兼容性、仓库规则、评审清单与宿主元数据统一到技能使用效率目标。

- 记录不再落盘整条 `plans` / `todoWrites` / `assistant` / `users` 事件线，也不再返回 `modelSelections` / `titles` / `firstUserText` / `lastUserText` / `tools`：前四类只用于给实例拍「当时」快照，整条落盘等于同一事实存两遍；后五类没有消费者。
- `counts` 由 16 个字段收到 10 个：删 `steps`、`republish`、`pending`、`unobservableCatalogLoads`、`results`、`instances`（后两个是数组长度，纯派生）。
- 清单行删 `captured`、`steps`、`pending`、`noActivity`、`pendingActivity`、`unobservableCatalogLoads`；技能行删 `exposureSessions`、`catalogExposures`、`injectionDuplicates`、`emptyContent`、`noActivity`、`versions`、`firstSeen`、`lastSeen`、`msAvg`、`triggered`（零消费者，或有同义字段）。
- `SCHEMA_VERSION` 升到 5：记录形状变了，旧清单下次刷新全量重建，不做迁移。

- `AGENTS.md` 恢复完整规则（仓库形态、必跑命令、七条不变量、隐私红线、改动边界、提交规范），并补上「同一事实只有一个字段名、一个公式、一处定义」。
- 一概念一名：清单行上的 `catalog.messages` / `catalog.revisions` 拍平为 `catalogMessages` / `catalogRevisions`，记录层 `counts.catalogs` 改名 `counts.catalogMessages`；`counts2` 改名 `instanceCounts`；证据徽标类名 `dsi-tier` 改名 `dsi-evidence`。命名表见 `docs/architecture.md` §2.1。
- `SCHEMA_VERSION` 升到 4：字段改名破坏缓存兼容，旧清单下次刷新全量重建，不做迁移。
- 证据对象一律由接口给：客户端删掉四个本地证据工厂与 `catalogEvidenceFor`，只按 `kind` / `reason` 选文案与颜色，不再重建证据。
- `ApiError` 与 `weekKey` / `parseTime` 从 `views.js` 拆到 `lib/http-errors.js` / `lib/time-bucket.js`；`api.js` 不再中转导出。
- `sha256` 只留 `lib/text.js` 一处，`registry.js` / `catalog.js` / `capture.js` 改为 import；`parse.js` 不再中转导出 `text.js` 与 `catalog.js` 的函数。

### Removed

- 总览旧遥测 KPI、周趋势和项目分布；单技能页周趋势、共同加载和 token 均值模块；技能列表次级重复加载与 token 列。
- README 中已不再代表现行界面的五张截图，原始视觉基线仍保存在冻结规格资产中。

- `counts.republish`：与 `catalogRevisions` 是同一个数的两种偏移（后者 = 前者 + 1），总览上的「重复发布」卡片与表格里的「目录版本」就是这一对。现在只留 `catalogRevisions`，需要「重发几次」时由 `catalogRevisions - 1` 推导。
- 清单行上的 `caps` 字段（客户端零引用，只有测试断言它）。
- 9 个死文案键（中英各 9 条）：`badge.capture` / `badge.compacted` / `badge.empty` / `badge.noActivity` / `label.badges` / `label.basis` / `label.chars` / `label.confidence` / `label.summary`。
- `summarize.js` 的 `BANNED` / `scanBanned` / `assertNoBanned` / `pct` / `captureOnly` / `TIERS` 移到 `tests/helpers/copy-policy.mjs`：文案规则只在测试里跑，不随运行时发布。
- `docs/design/` 加入 `.gitignore`（未跟踪的设计原型，不参与运行）。

## [0.3.0] - 2026-11-26

### Added

- 目录按 seq 重放：每次技能调用都判断「调用那一刻这个名字在不在目录里」，给出 `in-catalog` / `outside-catalog` / `unobservable` 三态，不再拿会话级并集冒充当时事实。
- 采集覆盖区间：记录 `capture.coverage`（fromSeq / toSeq / since），实例级得出「已采集 / 未采集 / 采集不完整」，历史会话不再被误标成已采集。
- 稳定证据代码：接口只返回 `{kind, source, reason, at}`（fact / association / inference / estimate / missing），中文由客户端查表，中文档位不再进 API。
- `sourceKind` 与来源集合：同一技能在历史里来自多个目录时逐项列出，注册表推导的来源标 `inference`。

### Changed

- 指标收敛到唯一一层：`metrics.skillAggregates()` 是唯一公式，总览与技能页的失败率、目录触发率读同一份数字。
- `loads` 统一指模型发起的 skill 工具调用；`userLoads` 单独计用户显式调用；`completed` / `pending` / `failures` 三个口径分开，失败率分母只算已完成的实例。
- `SCHEMA_VERSION` 升到 3：旧 schema 清单视为不可读，下次刷新全量重建，不做迁移。
- 索引只在任务收尾提交一次：取消的 full refresh 不覆盖上一份完整清单。
- 注册表按 cwd 分别保存快照；晚到的注册表只刷新快照，不再触发历史索引重建。
- 客户端六视图根节点改用语义类 `.dsi-view--{overview,skills,skill,sessions,session,instance}`，样式不再靠 `:has(> …)` 猜页面；证据样式改按 `data-kind` / `data-reason` 上色。
- `engines.dsh` 改为 `>=0.2.1-rc.2 <0.3.0`（单条支持线）。
- 界面改为「方案八 · 便签编年史」：软木板 / 纸片 / 便签 / 卷宗 / 唯一深色看板五种材质，纯 CSS 实现（只改 `src/client.js` 的 CSS 模板字符串，DOM、类名、数据、接口、文案不变）。实施记录与六视图截图见 `docs/specs/2026-11-20-visual-redesign-pinboard-chronicle-v8.md`。

### Fixed

- `/overview` 的 `kpis.republish` 改回按目录哈希变化求和，不再是「目录消息数 − 有目录的会话数」：同一份目录重发两次现在记 0，与设计口径（`observer-facts-design.md:74`）和 `scan-skills.mjs` 一致。
- `mergeCapture()` 不再用「带 `update:true` 的采集行条数」覆盖 `counts.republish`，采集过的会话与未采集的会话现在同一口径。
- `sessionRow()` 拆出 `catalog.messages`（目录事件数）与 `catalog.revisions`（相邻哈希不同的版本数），不再用一个 `catalog.versions` 同时表示两者；会话列表页两列分开显示。
- `analyzeSession()` 直接返回 `schemaVersion: 3`，不再只有 `slimRecord()` 落盘时才被覆盖。
- 中英文 README 的安装版本、设置表与功能清单同步到 0.3.0：删掉 `ai.enabled` 与「任务类型 / 阶段（推定）」，`index.maxSessions` 改为 5000。
- `docs/explainer.html` 标记为 0.1.0 历史版本并加顶部横幅，README 中英文移除其入口。

### Removed

- `POST /ai/summarize` 与整套 AI 配置（`config.ai`、`cacheAi`、`src/lib/ai.js`）：这条链路从未接通，留着只会让人以为能用。
- 任务类型 / 任务阶段启发式分类（`src/lib/classify.js`、`taskTypes`、`phases`）与相关页面卡片、列。
- 中文 `tier` 字段作为 API 契约（改为稳定代码）。
- `legacy/v0.2.1/` 冻结快照与 `tools/`（`legacy-lock.mjs`、`sync-legacy.mjs`）。
- `install/` 双版本分发层（版本矩阵、自定义 semver、探测、选择、打包）与 `dist:build` / `legacy:sync` 脚本。
- `docs/upgrade-dsh-0.2.1-to-0.2.2.md`、`docs/version-distribution.md`。

## [0.2.2] - 2026-11-19

### Added

- 适配 dsh 0.2.2（本机实测 `0.2.2-rc.3`，参考 `0.2.2-rc.4`）：`user/message` 只把 `source.kind === 'user'` 计入用户消息，排除 `runtime-context` 等宿主注入；`/dev/rebuild` 透出 `clientModules.rebuilt()` 返回的 artifact rev。
- `src/lib/compat.js`：宿主版本与能力上报；`/status` 新增 `host` 字段（release / line / capabilities / unavailable / skillsChange），读不到版本时标 `unknown`、不按能力猜线。
- 技能注册表快照优先走 `skills.snapshot()`，暴露 `registry.complete`（`skills.list()` 仍作为回退）。
- `legacy/v0.2.1/`：0.2.1 旧设计逐字节冻结（54 文件，sha256 锁），`tests/guard-legacy.test.mjs` 守卫。
- `install/`：按 dsh 版本自动分发的安装器（探测 → 矩阵选择 → 先卸载再安装），支持 `--dry-run`/`--check`/`--list-targets`/`--json` 与 `refuse|legacy|newest` 不支持策略。
- `docs/upgrade-dsh-0.2.1-to-0.2.2.md`、`docs/version-distribution.md`。

### Changed

- `engines.node` 收紧到 `>=24.9`（dsh 0.2.1-rc.2 起的宿主要求）。
- `engines.dsh` 改为 `>=0.2.2-rc.1 <0.3.0`；0.2.1 线由 0.2.0 插件承接。
- `/api/dsh-skill-review/status` 的 `registry` 增加 `complete`（快照是否完整）；`/dev/rebuild` 返回值增加 `rev`。
- `npm run test:ci` 增至 135 条用例（新增 semver / 分发 / 能力探测 / legacy 守卫 / 运行时上下文过滤）。

## [0.2.0] - 2026-11-17

### Changed

- 插件更名为 `dsh-skill-review`（包名、插件 id、API 前缀 `/api/dsh-skill-review`、默认数据目录 `<dshHome>/skill-review` 同步修改）。
- 仓库按 `dsh-context` 的单包布局重排：包清单在根 `package.json`，运行时源码进 `src/`，测试进 `tests/`，文档进 `docs/`，`cordis.patch.yml` 与 `icon.svg` 上移到根。
- README 按「安装 → 使用 → 页面分区 → 设置 → 注意事项 → 文档 → 许可证」重写，并补 `README_en.md`、`AGENTS.md`、`docs/{architecture,compatibility,privacy-and-auth}.md`。
- 旧数据目录（insight 后缀）在启动时一次性接管：复制到新目录、旧目录保留作备份，复制失败回退旧目录，见 `docs/compatibility.md`。

### Added

- Issue 模板 `bug_report.yml`、`feature_request.yml` 与模板选择页。

### Fixed

- 文档、解释页、源码注释与测试里的旧名、旧路径全部清理；冻结基线按新路径重算。

## [0.1.0] - 2026-11-17

首个可走 PR 流程的私有仓库版本。

### Added

- 四层事实页：总览 → 技能 → 会话 → 单次使用实例，全部由本地会话日志推导。
- 旁路采集：`session/event` 只追加到插件数据目录，不改写会话日志。
- 只读事实 API：`/api/dsh-skill-review/*`，含 status / overview / skills / skill / sessions / session / instance / export 等。
- 合成语料 e2e：`tests/fixtures/corpus/` 四份多帧 zstd 会话，覆盖目录曝光、重发、成功/失败加载、同会话重复加载、compaction 与 workspace 事件。
- CI：GitHub Actions，ubuntu-latest + windows-latest，Node 24。
- API 鉴权：拒绝跨站 `Origin` 与 `Sec-Fetch-Site: cross-site`；可选 Bearer token 模式（默认关闭）。
- 仓库级文件：README、CONTRIBUTING、LICENSE（MIT）、PR/Issue 模板。

### Security

- 版本控制中不含真实 session id、本机盘符路径或项目名；扫描快照与冻结 fixture 已移出版本控制。
- 威胁模型见 README「隐私与安全边界」：默认仅面向本机回环地址，本机同用户进程仍可读取，token 模式只是提高门槛。

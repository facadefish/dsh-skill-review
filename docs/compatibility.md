# 兼容性

本页说明插件依赖的宿主能力、支持的平台与版本、数据格式，以及从旧版升级时的注意事项。**源码与测试是最终依据**；这里的版本范围以 `package.json` 的 `engines` 为准。

## 1. DSH 0.4.0-rc.2 专项审计

本次按插件的实际调用逐项核对 DSH `0.4.0-rc.2` 源码（`packages/boot/app-boot/src/plugin-compatibility.ts` 的兼容预检：有 `engines.dsh` 时只看它，否则看全部 `@deepseek-ai/dsh*` peers，`semver.satisfies(..., { includePrerelease: true })`）；`engines.dsh` 与 4 个 `@deepseek-ai/dsh-*` peers 扩为 `>=0.2.2-rc.1 <0.5.0-0`（`<0.5.0` 在 `includePrerelease` 下会误放行 `0.5.0-rc.1`，故用 `<0.5.0-0`）。

| 插件使用面 | 0.4.0-rc.2 依据 | 结论 |
| --- | --- | --- |
| Cordis 服务键点号/冒号 | `vendor/cordis/src/utils.ts` P19 过渡层把 `.` 归一化为 `:`（`Inject.resolve`、`ctx.get`、Loader 均走它，静默、无告警；官方指南注明后续破坏版本移除） | 现有 `ctx.inject(['connection', 'connection.authentication'])` 在 0.3 原生、0.4 归一化后等价 `connection:authentication`、0.2.2 回退 `requestRejection`；不额外注册冒号键以免 0.4 起两个 fiber 重复执行 |
| 宿主准入 `connection.admit(request)` | `packages/client/connection/src/rpc-host.ts` 构造时绑定 `this.authentication = ctx['connection:authentication']`，`admit()` 直接调用 `authenticate(request)`；`ConnectionTrustRequest` 的 `headers`/`method`/`url`/`socket` 与 `PeerAdmission` 的 `{ peer }` / `{ rejection: 401 \| 403 \| 503 }` 与 `src/host/api.ts` 一致 | 有效；`api.ts` 的 `admitRef.current ?? connectionRef.current` 在 0.4 两条路径均可用，401/403/503 映射与异常失败关闭不变 |
| HTTP 路由认证 | `packages/host/webserver/src/index.ts` 的 `register()` 与 `WebRoute.auth`（默认 `'required'`）；`webserver/authorize` 对 `anonymous` 仍先跑 Host/Origin 栅栏 | 插件继续显式声明 `auth: 'anonymous'`，handler 内 `admit()` + Origin/Bearer 规则在路由前分流；裸 curl 无浏览器标记按设计放行 |
| 技能目录 `skills.snapshot({ cwd })` / `list({ cwd })` / 事件 `skills/change` | `packages/skill/skill/src/index.ts` 的 `list()`、`snapshot()`、`get()` 与 `skills/change` | 有效；`snapshot` 返回 `{ skills, complete }`，字段未变 |
| 宿主事件 `session/event`、`session/created` | `packages/core/session/src/index.ts` | 有效 |
| 版本探测 `clientModules.graph().release.version` 与 `rebuilt(id)` | `packages/client/modules/src/index.ts` | 有效；`0.4.0-rc.2` 归为 `0.4` 线 |
| 工作区改动 `workspaceChanges.summary(sessionId, seq)` | `packages/deliverables/workspace-changes/src/index.ts` | 有效 |
| token 估算 `tokenMeter.estimateMessage(message)` | `packages/llm/token-meter/src/index.ts` | 有效；失败仍回退字符估算 |
| 可选 Agent 工具 `tools.register()` | `packages/core/tools/src/schema.ts` 的 `ToolDefinition` 接受普通对象 `{ name, description, parameters, output: { schema, render }, execute }` | 有效；仍只经 `ctx.get('tools')` 读取 |
| 客户端清单与 UI 面 | `packages/client/modules/src/client/manifest.ts`；`ui-slots` / `locale` / `ui-layout` / `ui-sidebar-right` / `ui-conversation` | `dsh.client.platform: 'web'`、`immediately: false`、两个注入包名合法；`main`、`sidebar.panellist`、`sidebar.right.pane.tab(.title)`、`plugins.bundle.config`、`sidebarRightTabs.register()`、`layout.selectPanel()`、`uiWorkspace.openSession()` 均仍存在 |
| 会话格式 | `SESSION_FORMAT_VERSION = 4`，`session.v4.jsonl[.zstd]` | 未变；索引 schema 仍为 7，从旧版插件（schema 6）升级时首次启动会重建派生索引，原始日志与 capture 不丢 |

验证记录：`npm run test:ci`（typecheck、build、157+ 单测、`pack:check`）通过；`tests/unit-compat.test.mjs` 以最小 semver 比较器断言 `engines.dsh` 与 4 个 peers 覆盖 `0.4.0-rc.2`/`0.4.0` 且拒绝 `0.5.0-0`/`0.5.0-rc.1`/`0.5.0`；`0.4.0-rc.2` 宿主独立端口实测加载、HTTP 鉴权与客户端 bundle 见验收记录。

### DSH 0.3.0-rc.4 专项审计（历史）

以下按插件的实际调用逐项核对 DSH `dsh-v0.3.0-rc.4` 源码；结论仍有效。

| 插件使用面 | 0.3.0-rc.4 依据 | 结论 |
| --- | --- | --- |
| Cordis 插件入口 `name` / `version` / `inject` / `apply` / default 导出 | `vendor/loader/src/index.ts` 的 `unwrapExports()` 选择 default 对象；`vendor/cordis/src/registry.ts` 读取 `apply` 与 `inject` | 有效；default 对象与命名导出保持一致 |
| 配置 schema | `vendor/cordis/src/fiber.ts` 只读取 `Config['~standard'].validate()` | 原 `ConfigSchema` 不会生效；现新增标准 `Config`，复用 `normalizeConfig()` |
| 必需宿主注入 `webServer` | `packages/host/webserver/src/index.ts` 的 `Service` 与 `register()` | 有效；前缀路由注册与 disposer 语义不变 |
| HTTP 路由认证 | 同文件 `WebRoute.auth` 默认为 `'required'`，`'anonymous'` 才允许无 Peer 进入 handler | 已显式声明 `auth: 'anonymous'`；handler 内仍在路由前执行 `connection.admit()` / 旧版 `requestRejection()`，CLI/token 规则不再被宿主提前短路 |
| 宿主准入 `connection.admit(request)` | `packages/client/connection/src/rpc-host.ts` 返回 `{ peer }` 或 `{ rejection }`；`authentication` 从调用 fiber 解析 | 有效；保留双注入 scope、401/403/503 映射与异常失败关闭 |
| 技能目录 `skills.snapshot({ cwd })` / `list({ cwd })` | `packages/skill/skill/src/index.ts` 返回 `{ skills, complete }` / 数组 | 有效；字段 `name`、`description`、`invocation`、`source`、`provider`、`resourceBase`、可选 `path` 均仍存在 |
| 宿主事件 `session/event`、`session/created`、`skills/change` | `packages/core/agent-loop/src/` 与 `packages/skill/skill/src/index.ts` 的事件声明/调用 | 有效；事件名与监听语义未变 |
| 版本探测 `clientModules.graph().release.version` | `packages/client/modules/src/index.ts` 与 `client/manifest.ts` | 有效；`0.3.0-rc.4` 归为 `0.3` 线 |
| 开发重建 `clientModules.rebuilt(id)` | 同文件返回当前 artifact rev 或 `undefined` | 有效；现有字符串/`undefined` 处理匹配 |
| 工作区改动 `workspaceChanges.summary(sessionId, seq)` | `packages/deliverables/workspace-changes/src/types.ts` | 有效；仍同步返回 summary 或 `undefined` |
| token 估算 `tokenMeter.estimateMessage(message)` | `packages/llm/token-meter/src/` 及宿主调用方 | 有效；失败时仍回退到字符估算 |
| 可选 Agent 工具 `tools.register()` | `packages/core/tools/src/contracts.ts` 要求 `output { schema, render }` | 有效；可选服务只经 `ctx.get('tools')` 读取，避免 Cordis 属性代理在无 inject 时抛错 |
| 客户端清单 `dsh.client.platform` / `immediately` / `inject` | `packages/client/modules/src/client/manifest.ts` 的 `parseDshClient()` | 有效；`platform: 'web'`、`immediately: false` 与两个包名依赖均合法 |
| 客户端 slots / locale | `packages/client/ui-slots/src/client/index.ts`、`packages/client/locale/src/client/index.ts` | `slots.inject()` / `register()`、`locale.register()` / `subscribe()` 均有效 |
| 工作台与右侧栏 | 0.3 的 slot catalog 与 `ui-layout` / `ui-sidebar-right` | `main`、`sidebar.panellist`、`sidebar.right.pane.tab(.title)`、`plugins.bundle.config`、`sidebarRightTabs.register()`、`layout.selectPanel()`、`uiWorkspace.openSession()` 均仍存在 |
| bundle patch | `packages/boot/app-boot/src/` 与 `plugin-manager/src/patch.ts` 支持 `dsh.bundle.patch` | `cordis.patch.yml` 的 `insert` 与 `!!js` 用法有效；`dsh.manifestVersion` 是分发元数据，不替代 bundle patch |
| 会话格式 | `packages/core/session/src/types.ts` 的 `SESSION_FORMAT_VERSION = 4`；JSONL 持久化文件命名 | 当前日志仍是 `session.v4.jsonl[.zstd]`；读取器接受 v4 及后续显式版本，不解压时不修改日志 |

Node 版本需同时满足宿主：DSH 0.3.0-rc.4 自身声明 `^24.22.3 || >=26.13.1`；插件的 `>=24.9.0` 是代码下限，并不会降低宿主要求。

验证记录：除 `tests/unit-*.test.mjs` 的契约用例外，使用真实 0.3.0-rc.4 Cordis 与 WebServer 启动本插件，Connection 以契约桩按 Host、Origin 与 Cookie 返回准入结果；无浏览器标记的本地 HTTP 请求为 200，同源未认证浏览器请求为 401，已认证浏览器为 200，跨站请求为 403，配置归一化在真实 Cordis 加载路径生效。该探测只写仓库 `.tmp/`。

## 2. 版本要求

| 依赖 | 要求 | 原因 |
| --- | --- | --- |
| Node.js | `>=24.9.0` | 使用 Node 24 原生 `node:sqlite`、`node:zlib`（zstd）与 `node:worker_threads` |
| DSH | `>=0.2.2-rc.1 <0.5.0-0` | 覆盖 DSH `0.2.2`、`0.2.3`、`0.3.x` 与 `0.4.x`（停止兼容 `0.2.1`）；能力按 `host` 字段实际探测，缺失项如实上报 |
| 浏览器 | 支持 ES2022 与 CSS 变量的现代浏览器 | 页面只用宿主 `--dsw-*` 主题令牌，不引入外部资源 |

## 3. 平台

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| Windows 10/11 | 已验证 | CI `windows-latest`；路径兼容盘符与反斜杠 |
| Linux | 已验证 | CI `ubuntu-latest` |
| macOS | 未在 CI 覆盖 | 预期可用；会话日志路径与 POSIX 一致 |

CI 矩阵见 `.github/workflows/ci.yml`：两个操作系统 × Node 24，单并发跑 `npm run test:ci`（含 `typecheck`、`build`、单测、发包与消费方类型冒烟、`lib/` 零漂移校验）。

## 4. 数据格式

- 会话日志：`session.v4.jsonl.zstd` / `session.v5.jsonl.zstd`，**多帧** zstd；解码器按 RFC 8878 结构化帧头扫描流式逐帧解压，免疫载荷内嵌假魔数与 EOF 残帧，坏行只计数不丢整份。
- 索引 schema：`INDEX_SCHEMA_VERSION = 7`（`node:sqlite` WAL + FTS5 + `PRAGMA application_id` / `user_version`）。schema 不一致的旧库视为不可读，下次刷新全量重建，不做跨版本迁移。
- 旁路采集：追加写入 `<dataDir>/capture/<sessionId>.jsonl`；仅采集会话（尚无 `.jsonl.zst` 日志）会在增量索引中保留，不会被清理裁剪。

## 5. 从旧版升级

v0.2.0 起包名、插件 id、API 前缀与数据目录全部改为 `dsh-skill-review` / `skill-review`：旧包的 id 与数据目录均为 insight 后缀，新包统一为 review 后缀。

| 项目 | 旧 | 新 |
| --- | --- | --- |
| 包名 / 插件 id | 旧名（insight 后缀） | `dsh-skill-review` |
| API 前缀 | `/api/<旧名>` | `/api/dsh-skill-review` |
| 默认数据目录 | `<dshHome>/<旧目录>` | `<dshHome>/skill-review` |

迁移步骤：

1. 在插件管理器中移除旧 bundle（`remove_bundle <旧名>`），确认 profile 的 `cordis.patch.yml` 不再有旧 insert。
2. 安装新 bundle（本地目录 `link:` 或 tarball）。
3. 数据目录由插件在启动时**自动接管**（见下表）。旧目录只复制、不删除，确认新目录正常后可自行清理。
4. 重启宿主后确认 `/api/dsh-skill-review/status` 返回 `ready`。

启动时的接管规则（只对默认目录生效）：

| `<dshHome>/skill-review` | `<dshHome>/<旧目录>` | 行为 |
| --- | --- | --- |
| 不存在 | 存在 | 仅复制现役产物（`capture/`、`token`、`runtime-overrides.json`、`_meta.json`）到 `skill-review.migrating` 并原子 rename 落位，跳过已废弃的旧版 `sessions/` 与 `manifest.json` 缓存以免阻塞启动；旧目录完整保留作备份 |
| 存在 | 存在 | 以新目录为准，**不合并**旧内容；旧目录保留 |
| 不存在 | 不存在 | 新建空目录 |
| 任意 | 任意 | 显式配置了 `dataDir` 时完全不接管：自定义路径优先 |

- 复制失败（磁盘满、权限不足等）时插件回退到旧目录继续读写，并在宿主日志 `warn` 记 `legacy data dir migration failed (<code>)`，下次启动再试。
- 接管不搬运旧版 JSON 缓存：新索引库 `index.sqlite`（`INDEX_SCHEMA_VERSION = 7`）会在后台增量重建。

## 6. 版本支持与运行期能力探测

v1.2.0 维护单条兼容线：`engines.dsh = ">=0.2.2-rc.1 <0.5.0-0"`（覆盖 DSH `0.2.2`、`0.2.3`、`0.3.x` 与 `0.4.x`，已停止兼容 `0.2.1`）。安装支持 `GitHub Release` 预构建 `.tgz`、`dshmarket` 以及本机 `link:`。

运行期能力上报由 `src/host/compat.ts` 实现：从 `clientModules.graph().release.version` 读宿主版本；读不到时 `line` 为 `null`、`lineSource` 为 `unknown`，**不按能力猜版本线**。`/api/dsh-skill-review/status` 的 `host` 字段与 `config.agentToolRegistered` 均如实反映运行期状态。

## 7. 已知限制

- 历史会话里只有旁路采集才能拿到的字段（如改动文件清单）永远显示「当时未采集」。
- 多个 DSH 宿主实例共用同一数据目录会互相覆盖 manifest；请确保同一 `dataDir` 只被一个宿主使用。
- 页面依赖宿主的客户端模块注入；宿主版本过低时页面不会注册，但 API 仍可独立访问。
- token 模式只提高门槛，不隔离同用户进程（见 `docs/privacy-and-auth.md`）。

## 8. 卸载

优先使用 `plugin_manager` 的 `remove_bundle dsh-skill-review`：它先热卸载再从 profile 移除。若手动处理，删除 profile 的 `cordis.patch.yml` 中对应 `insert`，重启宿主即可。数据目录可保留（重装后继续用），也可删除。

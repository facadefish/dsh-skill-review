# 兼容性

本页说明插件依赖的宿主能力、支持的平台与版本、数据格式，以及从旧版升级时的注意事项。**源码与测试是最终依据**；这里的版本范围以 `package.json` 的 `engines` 为准。

## 1. 版本要求

| 依赖 | 要求 | 原因 |
| --- | --- | --- |
| Node.js | `>=24.9.0` | 使用 Node 24 原生 `node:sqlite`、`node:zlib`（zstd）与 `node:worker_threads` |
| DSH | `>=0.2.2-rc.1 <0.4.0-0` | 覆盖 DSH `0.2.2`、`0.2.3` 与 `0.3.x`（停止兼容 `0.2.1`）；能力按 `host` 字段实际探测，缺失项如实上报 |
| 浏览器 | 支持 ES2022 与 CSS 变量的现代浏览器 | 页面只用宿主 `--dsw-*` 主题令牌，不引入外部资源 |

## 2. 平台

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| Windows 10/11 | 已验证 | CI `windows-latest`；路径兼容盘符与反斜杠 |
| Linux | 已验证 | CI `ubuntu-latest` |
| macOS | 未在 CI 覆盖 | 预期可用；会话日志路径与 POSIX 一致 |

CI 矩阵见 `.github/workflows/ci.yml`：两个操作系统 × Node 24，单并发跑 `npm run test:ci`（含 `typecheck`、`build`、单测、发包与消费方类型冒烟、`lib/` 零漂移校验）。

## 3. 数据格式

- 会话日志：`session.v4.jsonl.zstd` / `session.v5.jsonl.zstd`，**多帧** zstd；解码器按 RFC 8878 结构化帧头扫描流式逐帧解压，免疫载荷内嵌假魔数与 EOF 残帧，坏行只计数不丢整份。
- 索引 schema：`INDEX_SCHEMA_VERSION = 6`（`node:sqlite` WAL + FTS5 + `PRAGMA application_id` / `user_version`）。schema 不一致的旧库视为不可读，下次刷新全量重建，不做跨版本迁移。
- 旁路采集：追加写入 `<dataDir>/capture/<sessionId>.jsonl`；仅采集会话（尚无 `.jsonl.zst` 日志）会在增量索引中保留，不会被清理裁剪。

## 4. 从旧版升级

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
- 接管不搬运旧版 JSON 缓存：新索引库 `index.sqlite`（`INDEX_SCHEMA_VERSION = 6`）会在后台增量重建。

## 5. 版本支持与运行期能力探测

v1.1.0 维护单条兼容线：`engines.dsh = ">=0.2.2-rc.1 <0.4.0-0"`（覆盖 DSH `0.2.2`、`0.2.3` 与 `0.3.x`，已停止兼容 `0.2.1`）。安装支持 `GitHub Release` 预构建 `.tgz`、`dshmarket` 以及本机 `link:`。

运行期能力上报由 `src/host/compat.ts` 实现：从 `clientModules.graph().release.version` 读宿主版本；读不到时 `line` 为 `null`、`lineSource` 为 `unknown`，**不按能力猜版本线**。`/api/dsh-skill-review/status` 的 `host` 字段与 `config.agentToolRegistered` 均如实反映运行期状态。

## 6. 已知限制

- 历史会话里只有旁路采集才能拿到的字段（如改动文件清单）永远显示「当时未采集」。
- 多个 DSH 宿主实例共用同一数据目录会互相覆盖 manifest；请确保同一 `dataDir` 只被一个宿主使用。
- 页面依赖宿主的客户端模块注入；宿主版本过低时页面不会注册，但 API 仍可独立访问。
- token 模式只提高门槛，不隔离同用户进程（见 `docs/privacy-and-auth.md`）。

## 7. 卸载

优先使用 `plugin_manager` 的 `remove_bundle dsh-skill-review`：它先热卸载再从 profile 移除。若手动处理，删除 profile 的 `cordis.patch.yml` 中对应 `insert`，重启宿主即可。数据目录可保留（重装后继续用），也可删除。

# 兼容性

本页说明插件依赖的宿主能力、支持的平台与版本、数据格式，以及从旧版升级时的注意事项。**源码与测试是最终依据**；这里的版本范围以 `package.json` 的 `engines` 为准。

## 1. 版本要求

| 依赖 | 要求 | 原因 |
| --- | --- | --- |
| Node.js | `>=24` | 使用 `node:zlib` 的 zstd 解码与原生 ESM/test runner |
| DSH | `>=0.2.0-rc.2` | 需要 `webServer.register` 的 prefix 路由、`session/event` 事件与客户端模块加载协议 |
| 浏览器 | 支持 ES2022 与 CSS 变量的现代浏览器 | 页面只用 `--dsw-*` 主题变量，不引入外部资源 |

## 2. 平台

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| Windows 10/11 | 已验证 | CI `windows-latest`；路径兼容盘符与反斜杠 |
| Linux | 已验证 | CI `ubuntu-latest` |
| macOS | 未在 CI 覆盖 | 预期可用；会话日志路径与 POSIX 一致 |

CI 矩阵见 `.github/workflows/ci.yml`：两个操作系统 × Node 24，单并发跑全量用例。

## 3. 数据格式

- 会话日志：`session.v4.jsonl.zstd`，**多帧** zstd；解码器逐帧处理，坏行只计数不丢整份。
- 索引 schema：`SCHEMA_VERSION = 2`。schema 变更必须同时改 `tests/e2e-corpus.test.mjs` 的写死断言。
- manifest 是单个 JSON 文件；`revision` 用于增量刷新，不做跨版本迁移。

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
3. 旧数据目录**不会自动迁移**。要保留历史索引，可在宿主停止时把旧目录复制为 `skill-review/`；插件不承诺跨版本 schema 兼容，最稳妥的是让新插件重新索引一次。
4. 重启宿主后确认 `/api/dsh-skill-review/status` 返回 `ready`。

## 5. 已知限制

- 历史会话里只有旁路采集才能拿到的字段（如改动文件清单）永远显示「当时未安装插件」。
- 多个 DSH 宿主实例共用同一数据目录会互相覆盖 manifest；请确保同一 `dataDir` 只被一个宿主使用。
- 页面依赖宿主的客户端模块注入；宿主版本过低时页面不会注册，但 API 仍可独立访问。
- token 模式只提高门槛，不隔离同用户进程（见 `docs/privacy-and-auth.md`）。

## 6. 卸载

优先使用 `plugin_manager` 的 `remove_bundle dsh-skill-review`：它先热卸载再从 profile 移除。若手动处理，删除 profile 的 `cordis.patch.yml` 中对应 `insert`，重启宿主即可。数据目录可保留（重装后继续用），也可删除。

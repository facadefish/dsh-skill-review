# Changelog

遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的写法，版本号遵循语义化版本。

## [Unreleased]

### Changed

- 界面改为「方案八 · 便签编年史」：软木板 / 纸片 / 便签 / 卷宗 / 唯一深色看板五种材质，纯 CSS 实现（只改 `src/client.js` 的 CSS 模板字符串，DOM、类名、数据、接口、文案不变）。实施记录与六视图截图见 `docs/specs/2026-11-20-visual-redesign-pinboard-chronicle-v8.md`。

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

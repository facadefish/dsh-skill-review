# Changelog

遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的写法，版本号遵循语义化版本。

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

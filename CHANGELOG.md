# Changelog

遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的写法，版本号遵循语义化版本。

## [0.1.0] - 2026-11-17

首个可走 PR 流程的私有仓库版本。

### Added

- 四层事实页：总览 → 技能 → 会话 → 单次使用实例，全部由本地会话日志推导。
- 旁路采集：`session/event` 只追加到插件数据目录，不改写会话日志。
- 只读事实 API：`/api/dsh-skill-insight/*`，含 status / overview / skills / skill / sessions / session / instance / export 等。
- 合成语料 e2e：`test/fixtures/corpus/` 四份多帧 zstd 会话，覆盖目录曝光、重发、成功/失败加载、同会话重复加载、compaction 与 workspace 事件。
- CI：GitHub Actions，ubuntu-latest + windows-latest，Node 24。
- API 鉴权：拒绝跨站 `Origin` 与 `Sec-Fetch-Site: cross-site`；可选 Bearer token 模式（默认关闭）。
- 仓库级文件：README、CONTRIBUTING、LICENSE（MIT）、PR/Issue 模板。

### Security

- 版本控制中不含真实 session id、本机盘符路径或项目名；扫描快照与冻结 fixture 已移出版本控制。
- 威胁模型见 README「隐私与安全边界」：默认仅面向本机回环地址，本机同用户进程仍可读取，token 模式只是提高门槛。

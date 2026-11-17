# dsh-skill-insight

把「DSH 里技能到底有没有被用上」从感觉变成**可下钻的本地事实**：总览 → 技能 → 会话 → 单次使用实例。

所有数字都从本机会话日志推导，插件只做旁路采集，不改写会话日志、不联网。

## 它解决什么问题

DSH 会话日志里其实记录了技能目录注入（catalog）、模型发起的技能加载（load）、用户直接调用（invocation）以及失败。但这些事件散落在多帧压缩的 JSONL 里，人工翻日志既慢又容易把「目录里出现过」误当成「真的被加载过」。

本插件做三件事：

1. **旁路采集**：订阅 `session/event`，把原始事件追加到插件自己的数据目录（默认 `~/.dsh/skill-insight/`）。
2. **增量索引**：把事件解析成会话级事实，写入 manifest，保留 revision 以支持增量刷新。
3. **只读展示**：一个四层事实页 + 一组只读 API，用来回答「哪些技能只是挂了名」「哪些技能被反复加载」「哪次加载失败了」。

## 目录结构

```
plugin/dsh-skill-insight/   插件本体（宿主以 link: 引用，不从 npm 安装）
  index.js                  插件入口：配置归一化、采集/索引/API 装配
  lib/                      解析、索引、指标、API、采集、注册表
  client.js                 前端页面
  explainer.html            图文说明
test/                       单元、冒烟、e2e、守卫用例
  fixtures/corpus/          合成多帧 zstd 语料（无真实会话/路径）
docs/superpowers/specs/     设计与实现规格（冻结，只读）
scan-skills.mjs             离线扫描本机会话日志的脚本（冻结）
```

## 快速开始

本仓库是**插件源码**，不是独立服务。宿主已经通过 `link:` 指向 `plugin/dsh-skill-insight/`，所以：

- 不需要 `npm install`，也不需要 `npm publish`（包是 `private`）。
- 不要在开发过程中安装/卸载/禁用插件；改完代码由宿主自身的插件加载机制生效。
- 运行期数据写在插件数据目录，开发与测试**不写** `~/.dsh` 下的其它内容。

本地自检：

```bash
npm test        # 全量用例，默认并行
npm run test:ci # 全量用例，单并发（CI 同款）
node scan-skills.mjs  # 打印本机七个汇总数，仅读日志
```

## 四层事实

| 层 | 回答的问题 | 主要字段 |
| --- | --- | --- |
| 总览 | 一共多少会话/技能/加载/失败？ | sessions、loads、userLoads、failures、chars |
| 技能 | 这个技能被注入多少次、加载多少次、失败几次？ | catalogs、republish、instances、loads |
| 会话 | 这次会话里技能目录变了没有、加载了几次？ | counts、timeline、compactions、workspace |
| 实例 | 这一次加载是谁触发、成功还是失败？ | trigger、callId、result、error |

判定口径（容易踩坑的两条）：

- **目录曝光 ≠ 被使用**：`catalog` 只说明技能出现在注入列表里；`load` 必须是模型真的发起了 `skill` 工具调用。
- **重发按目录哈希判定**：同一会话里目录内容变化（哪怕只改一行描述）计一次 republish，不是按消息条数。

## 配置

插件配置在宿主侧传入，核心项：

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `dataDir` | `<dshHome>/skill-insight` | 采集与索引的落盘目录 |
| `sessionsRoot` | `<dshHome>/sessions` | 会话日志根目录 |
| `capture.enabled` | `true` | 是否订阅并追加事件 |
| `ai.enabled` | `false` | 是否允许调用模型做摘要 |
| `index.autoRefresh` | `true` | 索引是否自动刷新 |
| `http.requireToken` | `false` | 是否要求 `Authorization: Bearer <token>` |

`dshHome` 取 `DSH_HOME` 环境变量，未设置时用 `~/.dsh`。

## 隐私与安全边界

这个插件读的是**你自己的会话日志**，所以默认假设「本机可信、局域网不可信」：

- 服务只应绑定回环地址；不要把它暴露到公网或反向代理后面。
- API 会拒绝跨站请求：`Origin` 与宿主自身 origin 不一致 → `403`；`Sec-Fetch-Site: cross-site` → `403`；没有 `Origin` 的本地请求（curl、脚本）放行。
- 可选的 token 模式：开启 `http.requireToken` 后，除 `OPTIONS` 外的请求都必须带 Bearer token；未配置 token 时首次请求会在 `~/.dsh/skill-insight/token` 生成一个随机 token（权限 `0600`）。
- **威胁模型要说清楚**：Origin/token 检查挡的是「浏览器里的别的站点」和「不知道 token 的进程」，**不挡**同用户的本地进程——它本来就能直接读 `~/.dsh`。所以 token 模式是提高门槛，不是沙箱。
- 仓库里不含真实 session id、盘符路径或项目名；e2e 用的是合成语料，扫描快照与真实 fixture 已被 `.gitignore` 排除。

## 开发与测试

- 每个测试文件使用独立的 `.tmp/<测试名>/` 临时根目录，默认并行互不干扰；`test:ci` 用单并发复现最保守的执行顺序。
- `test/e2e-corpus.test.mjs` 用真实索引器跑 `test/fixtures/corpus/` 下的四份多帧 zstd 会话，七项汇总与每会话十五个字段全部写死，防止解析/统计口径被悄悄改掉。
- `test/guard-*.test.mjs` 是守卫：冻结文件的哈希不能被改、仓库文件清单不能越界、跑测试不能写 `~/.dsh`。
- `test/verify-real.mjs` 需要显式传入 `--reference <快照>` 才会和真实日志对比，避免误用仓库里的旧快照。

CI 见 `.github/workflows/ci.yml`：ubuntu-latest 与 windows-latest，Node 24。

## English abstract

`dsh-skill-insight` turns DSH skill usage into drill-down local facts (overview → skill → session → instance). It captures session events on the side, indexes them incrementally, and serves a read-only page plus a read-only API. Nothing leaves the machine. Cross-site browser requests are rejected; an optional Bearer-token mode raises the bar for local processes but is explicitly not a sandbox. Tests run on synthetic, multi-frame zstd sessions, and guard suites keep frozen files frozen and `~/.dsh` untouched.

## License

MIT，见 [LICENSE](LICENSE)。

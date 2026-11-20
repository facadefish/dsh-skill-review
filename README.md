# dsh-skill-review

中文 | [English](README_en.md)

MIT · Node ≥ 24.9 · DSH 0.2.2（0.2.1 线见 `legacy/`） · 私有不发布

把「DSH 里技能到底有没有被用上」从感觉变成**可下钻的本地事实**：总览 → 技能 → 会话 → 单次使用实例。所有数字都从本机会话日志推导，插件只做旁路采集，不改写会话日志、不联网。

> 如果你也遇到过「目录里明明有 20 个技能，模型却反复只用那 2 个」——这个插件就是为回答这类问题写的：曝光了多少、真正加载了几次、哪几次失败、重复加载了几次。

## 特性

- **旁路采集，零侵入**：订阅 `session/event`，原始事件只追加到插件自己的数据目录，会话日志一个字节都不改。
- **增量索引**：事件解析成会话级事实写入 manifest，带 revision，刷新只处理变化的日志。
- **四层下钻**：总览回答「一共多少」，技能页回答「这个技能表现如何」，会话页回答「这次发生了什么」，实例页回答「这一次成功还是失败」。
- **只读 API**：`/api/dsh-skill-review/*`，不提供写入、删除、执行入口。
- **本机优先**：默认只服务回环地址；跨站浏览器请求直接 `403`；可选 Bearer token 模式。
- **可核验的基线**：合成语料 e2e 把七项汇总和每会话十五个字段写死，解析口径被改动会立刻红。

## 安装 / 更新

本仓库是**插件源码**，不是独立服务；包是 `private`，不发布到 npm。

### 在 DeepSeek Harness 网页版或桌面版中安装

1. 打开 **设置 → 插件**。
2. 选择「从本地目录添加」，指向本仓库根目录（开发期用 `link:`，改源码即时生效）。
3. 让宿主加载插件；页面出现「技能审查」入口即安装成功。

### 按 dsh 版本自动安装（推荐）

仓库同时维护 0.2.2 与 0.2.1 两条版本线；安装器探测本机 dsh 版本后自动选择对应插件版本：

```bash
node install/run.mjs --profile web --dry-run   # 先看计划
node install/run.mjs --profile web             # 探测 → 选择 → 先卸载再安装
```

版本矩阵见 `install/targets.json`，完整说明见 `docs/version-distribution.md`。

### 使用 `dsh` CLI 安装

```bash
dsh plugin --profile web add link:<本仓库绝对路径>
# 或使用 npm pack 出来的快照：
dsh plugin --profile web add file:<repo>/.tmp/dsh-skill-review-0.2.0.tgz
```

安装等价于在 `~/.dsh/profiles/web` 下 `pnpm add <spec>`，并把包名写进 profile 的 `dsh.profile.bundles`。热加载在场时无需重启；否则重启宿主后生效。

### 更新

- 源码直连：`git pull` 后由宿主热加载或重启。
- 快照安装：重新 `npm pack`，把新 tarball 装一次。

## 使用方法

| 入口 | 回答的问题 | 打开方式 |
| --- | --- | --- |
| 总览 | 一共多少会话、技能、加载、失败？ | 侧边栏「技能审查」或 `#/overview` |
| 技能列表 | 哪些技能被曝光、哪些真的被加载？ | `#/skills` |
| 技能详情 | 这个技能的触发率、失败率、重复加载如何？ | 点技能名 |
| 会话列表 | 这次会话目录变了吗、加载了几次？ | `#/sessions` |
| 会话详情 | 时间线、compaction、改动文件、空白段 | 点会话标题 |
| 单次实例 | 这一次是谁触发、参数是什么、成功还是失败？ | 点实例 |

判定口径（最容易踩坑的两条）：

- **目录曝光 ≠ 被使用**：`catalog` 只说明技能出现在注入列表里；`load` 必须是模型真的发起了 `skill` 工具调用。
- **重发按目录哈希判定**：同一会话里目录内容变化（哪怕只改一行描述）计一次 `republish`，不是按消息条数。

## 🗂️ 技能审查页面

页面是一个三入口的下钻结构，不堆指标：每一层只回答一个问题，点进去才展开下一层。

| 分区 | 内容 |
| --- | --- |
| 顶栏 | 当前数据范围、索引状态、刷新按钮 |
| 总览卡片 | 会话 / 技能 / 加载 / 失败 / 注入字符 / 触发率 |
| 列表 | 技能、会话，可排序、可深链 |
| 详情 | 趋势、时间线、使用实例、依据与证据档位 |

### 📊 总览

- **KPI 卡片**：会话数、技能数、模型加载、显式调用、失败、注入字符。
- **加载最多的技能**：按 `load` 计数排序，点名字进技能页。
- **曝光但没触发**：出现在目录里却一次都没被加载的技能——最值得先看的一栏。
- **按周趋势**：加载与失败随周变化。
- **任务类型 / 阶段（推定）**：固定词表 + 依据，标「推定」档位，不当成事实。

### 🧩 技能页

- **曝光会话 vs 触发会话**：同一个技能被多少会话看到、在多少会话里被真正加载。
- **触发率 / 失败率**：比率带分子分母，分母为 0 时显式写「不可获得」而不是 0。
- **重复加载**：同会话同技能多次加载、同哈希注入。
- **来源**：内置 / 项目 / 自定义 / 未知，路径前缀推定并标注证据档位。
- **同会话一起加载**：常与哪些技能一起出现。

### 🗂 会话页

- **时间线**：轮次、步骤、技能调用、结果事件按序展开。
- **目录消息与重发**：本会话注入了几次目录、内容是否变化。
- **Compaction**：被折叠的序号区间与 token 数。
- **空白段**：没有任何技能活动的轮次区间。
- **改动文件**：只在安装插件之后的新会话可得；历史会话如实显示「当时未安装插件」。

### 🔍 实例页

- 五段句：谁触发、加载了什么、参数与字符数、结果、失败原因。
- 证据档位：直接从日志读到的标「事实」，推断出来的标「推定」。
- 顶部提示条：会话发生在插件安装之前时，说明哪些字段无法回溯。

## ⚙️ 设置

插件配置由宿主侧传入，核心项：

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `dataDir` | `<dshHome>/skill-review` | 采集与索引的落盘目录 |
| `sessionsRoot` | `<dshHome>/sessions` | 会话日志根目录 |
| `capture.enabled` | `true` | 是否订阅并追加事件 |
| `ai.enabled` | `false` | 是否允许调用模型做摘要 |
| `index.autoRefresh` | `true` | 索引是否自动刷新 |
| `index.maxSessions` | 不限 | 单次索引最多处理的会话数 |
| `http.requireToken` | `false` | 是否要求 `Authorization: Bearer <token>` |
| `http.token` | 空 | 显式指定 token（测试用） |
| `http.tokenFile` | `<dshHome>/skill-review/token` | token 文件路径 |

`dshHome` 取 `DSH_HOME` 环境变量，未设置时用 `~/.dsh`。

## ⌨️ 路由与命令

页面用 hash 路由，深链不依赖宿主 URL 方案：

```
#/overview
#/skills
#/sessions
#/skill/<技能名>
#/session/<会话 id>
#/instance/<会话 id>/<实例 id>
```

只读 API 前缀：`/api/dsh-skill-review`，含 `status`、`overview`、`skills`、`skill`、`sessions`、`session`、`instance`、`export` 等端点；`POST /refresh` 只触发索引刷新。

## 隐私与安全边界

这个插件读的是**你自己的会话日志**，默认假设「本机可信、局域网不可信」：

- 服务只应绑定回环地址；不要暴露到公网或反向代理后面。
- API 会拒绝跨站请求：`Origin` 与宿主自身 origin 不一致 → `403`；`Sec-Fetch-Site: cross-site` → `403`；没有 `Origin` 的本地请求（curl、脚本）放行。
- 可选的 token 模式：开启 `http.requireToken` 后，除 `OPTIONS` 外的请求都必须带 Bearer token；未配置 token 时首次请求会在 `~/.dsh/skill-review/token` 生成一个随机 token（权限 `0600`）。
- **威胁模型要说清楚**：Origin/token 检查挡的是「浏览器里的别的站点」和「不知道 token 的进程」，**不挡**同用户的本地进程——它本来就能直接读 `~/.dsh`。所以 token 模式是提高门槛，不是沙箱。
- 仓库里不含真实 session id、盘符路径或项目名；e2e 用的是合成语料，扫描快照与真实 fixture 已被 `.gitignore` 排除。

更多细节见 [docs/privacy-and-auth.md](docs/privacy-and-auth.md)。

## 注意事项

- 历史会话无法补采：只有旁路采集才拿得到的字段（例如改动文件清单）会显示「当时未安装插件」。
- 比率一律带分子分母；分母为 0 显示「不可获得」，不写 0。
- 「推定」档位是启发式分类，不是事实；页面会同时给出依据。
- 索引在后台增量执行；首次打开大历史可能要先等一轮刷新。
- 从旧版（insight 后缀）升级过来时，插件启动会把旧数据目录一次性复制成 `<dshHome>/skill-review`（旧目录保留作备份）；复制失败则回退用旧目录继续读写。详见 [docs/compatibility.md](docs/compatibility.md)。

## 文档

- [docs/architecture.md](docs/architecture.md)：四层数据流、模块边界与不变量。
- [docs/compatibility.md](docs/compatibility.md)：DSH/Node 版本、平台、数据目录与改名迁移。
- [docs/upgrade-dsh-0.2.1-to-0.2.2.md](docs/upgrade-dsh-0.2.1-to-0.2.2.md)：0.2.1 → 0.2.2 破坏面调研、失效项与修复记录。
- [docs/version-distribution.md](docs/version-distribution.md)：双版本线、自动探测与按版本安装。
- [docs/privacy-and-auth.md](docs/privacy-and-auth.md)：鉴权矩阵与威胁模型。
- [docs/specs/](docs/specs/)：设计与实现规格（历史基线，冻结只读）。
- [docs/explainer.html](docs/explainer.html)：一页图文说明。

## 开发与测试

```bash
npm test          # 全量用例，默认并行
npm run test:ci   # 全量用例，单并发（CI 同款）
node scan-skills.mjs  # 只读扫描本机会话日志，打印七项汇总
```

- 每个测试文件使用独立的 `.tmp/<测试名>/` 临时根目录，默认并行互不干扰。
- `tests/e2e-corpus.test.mjs` 用真实索引器跑 `tests/fixtures/corpus/` 下的四份多帧 zstd 会话，七项汇总与每会话十五个字段全部写死。
- `tests/guard-*.test.mjs` 是守卫：冻结文件哈希不能改、仓库文件清单不能越界、跑测试不能写 `~/.dsh`。
- `tests/verify-real.mjs` 需要显式传入 `--reference <快照>` 才会和真实日志对比。

CI 见 [.github/workflows/ci.yml](.github/workflows/ci.yml)：ubuntu-latest 与 windows-latest，Node 24。

## 喜欢它？

- 用它找出「曝光但从未触发」的技能，再决定是删掉还是改描述。
- 发现问题请开 issue；提交代码前先读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

MIT，见 [LICENSE](LICENSE)。

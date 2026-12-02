# 架构

这份文档描述**数据怎么流动、模块边界在哪、哪些不变量不能破**。运行时行为以 `src/` 为准，本文与源码冲突时以源码为真。

## 1. 一次数据流动

```
DSH 会话日志 (session.v4.jsonl.zstd)
        │  只读，逐帧解压
        ▼
capture.js  ── session/event ──►  <dataDir>/events/…（旁路追加）
        │
        ▼
parse.js  analyzeSession()  ──►  单个会话的事实（catalogs / loads / invocations / results / instances / timeline / compactions / workspace）
        │
        ▼
indexer.js  ── 增量索引 ──►  slimRecord + <dataDir>/manifest.json（revision 记录）
        │
        ├──► metrics.js  buildManifest()  ──►  totals / sessions / skills 汇总
        │
        └──► api.js  createApi()  ──►  只读 HTTP API（/api/dsh-skill-review/*）
                                             │
                                             ▼
                                     client.js  ──►  四层下钻页面
```

关键点：**展示层永远不直接读会话日志**。日志 → 解析 → 索引 → API → 页面，每一层都可以单独测试；页面只消费 API 返回的 JSON。

## 2. 模块边界

| 模块 | 职责 | 不该做的事 |
| --- | --- | --- |
| `src/index.js` | 插件入口：配置归一化、装配 capture/indexer/api、注册路由、生命周期 | 不写解析/统计逻辑 |
| `src/lib/capture.js` | 订阅 `session/event`，把原始事件追加到数据目录 | 不改写原始会话日志 |
| `src/lib/logfile.js` | 多帧 zstd 解码、坏行计数、安全文件名 | 不解释事件语义 |
| `src/lib/parse.js` | 事件 → 单会话事实；目录哈希、加载/结果配对、失败口径 | 不落盘、不做跨会话聚合 |
| `src/lib/indexer.js` | 增量索引、`slimRecord`、manifest 落盘、revision | 不提供 HTTP |
| `src/lib/metrics.js` | 跨会话汇总、技能行、比率与证据档位 | 不读日志文件 |
| `src/lib/api.js` | 路由、鉴权闸门、JSON 编码、错误映射 | 不计算业务口径 |
| `src/client.js` | 页面渲染、hash 路由、国际化文案 | 不推导统计值 |
| `src/lib/config.js` | 配置归一化与默认值 | 不做 I/O |
| `src/lib/compat.js` | 宿主版本/能力探测（`clientModules.graph().release` + 能力布尔） | 不做降级决策之外的事、不写数据 |
| `src/lib/registry.js` | 技能注册表快照：优先分层 `skills.snapshot()`，退回 `list()` | 不解释技能正文 |
| `src/lib/datadir.js` | 旧默认数据目录的一次性接管：复制 + 整目录 rename、失败回退 | 不删旧目录、不合并两份数据 |
| `src/lib/catalog.js` | 按 seq 重放目录：调用那一刻这个名字在不在目录里 | 不用会话级并集代替调用时事实 |
| `src/lib/instances.js` | 实例构建与计数（loads / completed / failures / 目录内外） | 不读日志、不落盘 |
| `src/lib/record.js` | 采集覆盖区间、记录瘦身、日志与采集的合并 | 不改写日志事实 |
| `src/lib/evidence.js` | 稳定证据代码（kind / source / reason） | 不做业务判断 |
| `src/lib/summarize.js` | 模板句、比率与三种沉默的措辞 | 不判断数据真伪 |
| `src/lib/text.js` | 文本归一、正文抽取、sha256 | 不解释事件语义 |
| `src/lib/http-errors.js` | `ApiError`：HTTP 状态码 + 稳定错误码 | 不含业务口径 |
| `src/lib/time-bucket.js` | `parseTime` / `weekKey`：时间解析与本地周桶 | 不格式化页面文案 |
| `src/lib/views.js` | 六个视图的响应组装 | 不做 HTTP、不读文件、不做除法 |

### 2.1 一个概念一个名字

改字段或新增字段前先看这张表，再 `grep` 一遍同义词。同一个概念出现第二个名字，
页面、缓存和测试就会各说一套。

| 概念 | 唯一名字 | 不要再写 |
| --- | --- | --- |
| 目录事件数 | `catalogMessages` | `counts.catalogs`、`catalog.messages` |
| 目录版本数 | `catalogRevisions` | `catalog.revisions`、`republish`、`republish + 1` 的心算 |
| 模型加载数 | `loads` | `modelLoads` |
| 实例重算的计数 | `instanceCounts` | `counts2` |
| 证据标签 | `evidence`（类名 `dsi-evidence`） | `tier`、`dsi-tier` |
| HTTP 错误 | `ApiError`（`lib/http-errors.js`） | 从 `views.js` / `api.js` 中转导出 |
| 本地周桶 | `weekKey`（`lib/time-bucket.js`） | 从 `views.js` 中转导出 |

改名会破坏索引缓存兼容：manifest 与 `sessions/<id>.json` 都带 `schemaVersion`，
字段改名必须同时升 `SCHEMA_VERSION`，否则旧清单会被当成新格式读出一片 `undefined`。

## 3. 不变量

1. **只追加**：采集只往数据目录追加事件；会话日志只读。`tests/guard-sessions.test.mjs` 用写入口探针证明测试期间零写入 `~/.dsh`。
2. **曝光与加载分离**：`catalog`（目录注入）与 `load`（`skill` 工具调用）是两种事实，任何统计字段都必须能说清来源。
3. **重发按哈希**：同一会话里目录内容哈希变化计一次目录版本；消息重复不算。`catalogMessages`（目录事件数）与 `catalogRevisions`（相邻哈希不同的版本数）是两个字段，任何接口都不得用一个字段同时表示两者。`catalogRevisions` 是**唯一**的版本数口径：`republish` 已删除，需要「重发了几次」时由 `catalogRevisions - 1` 现场推导，不再单独存一个偏移量。
4. **失败只在带 `error` 时计数**：工具返回普通文本不是失败。
5. **比率带分母**：分母为 0 输出「不可获得」，不输出 0。
6. **证据档位**：直接读日志得到的是「事实」，启发式推断标「推定」，读不到的显式写「不可观察」或「当时未采集」（采集覆盖只能证明「早于覆盖」，不能证明「没装插件」）。
7. **记录瘦身**：`slimRecord` 丢掉正文与长参数，只保留展示需要的字段与估算 token。
8. **包根即插件**：仓库根 `package.json` 是包清单，`src/` 是运行时源码；没有构建步骤，Node 直接执行 ESM。
9. **唯一指标层**：所有比率与计数只在 `metrics.js` / `views.js` 算一次，页面与接口读同一份数字。
10. **证据是代码不是措辞**：接口只给 `{kind,source,reason,at}` 稳定代码，中文由客户端查表。

## 3.1 只做观察

这个插件只回答「日志里记了什么」，不回答「怎么用技能更好」。没有评分、建议、A/B、模型总结，也没有自动决策；删掉的 AI 归纳与任务分类不是待办，是设计结论。

## 4. 数据目录布局

```
<dshHome>/skill-review/
  events/            旁路采集的原始事件（按会话分文件）
  manifest.json      索引结果 + revision
  token              可选 Bearer token（首次开启 token 模式时懒生成，0600）
```

`<dshHome>` 取 `DSH_HOME`，默认 `~/.dsh`；测试与开发一律指向 `.tmp/`。

默认目录在 v0.2.0 换过名（旧版是 insight 后缀）。启动时 `src/lib/datadir.js` 做一次性接管：新目录不存在、旧目录存在时，先复制到 `<dataDir>.migrating` 再整目录 rename 落位，旧目录保留作备份；复制失败则回退用旧目录并在宿主日志记 `warn`。规则表见 `docs/compatibility.md` §4。

## 5. 为什么不用数据库

会话数量在本机量级（数百到数千），一次全量索引在秒级；manifest 是单个 JSON 文件，便于备份、diff 和脱敏审查，也避免引入原生依赖。代价是全量重写 manifest，但索引本身是增量解析，重写成本可接受。

## 7. 只有一条代码线

0.3.0 起仓库只维护一条线：插件 0.3.0 支持 DSH `>=0.2.1-rc.2 <0.3.0`，Node `>=24.9`。

上一版曾用 `legacy/` 冻结 0.2.1 快照、用 `install/` 按宿主版本分发两个插件版本。这两套东西都已删除：它们的维护成本（两份代码同时正确、自定义 semver、打包矩阵）换来的只是「旧宿主也能装」，而这个插件本来就是本机工具，升级宿主比维护双线便宜。

安装只有两条路：`link:` 指向仓库根，或 `npm pack` 出单个 tarball。

## 8. 测试分层

| 层 | 文件 | 证明什么 |
| --- | --- | --- |
| 单元 | `tests/unit-*.test.mjs` | 解析、指标、配置、鉴权、注册表的口径 |
| 冒烟 | `tests/smoke-host.test.mjs` | 真实宿主装配、路由、页面数据流 |
| 客户端 | `tests/client-mount.test.mjs` | 模块格式、hook 顺序、路由、禁词 |
| e2e | `tests/e2e-corpus.test.mjs` | 真实索引器 + 合成多帧 zstd 语料，字段全部写死 |
| 守卫 | `tests/guard-*.test.mjs` | 冻结哈希、白名单、零写 `~/.dsh` |

# Skill Insight：施工文档 v2（把日志里没有的数据造出来）

- 状态：待确认
- 对应需求稿：`docs/superpowers/specs/2026-11-12-dsh-skill-insight-design.md`（262 行）
- 依托：DeepSeek Harness 0.2.1-rc.5，插件形态，不改核心
- 一句话：**日志给的是"已经发生的事实"，插件再补一条"发生时就记下来的事实"**——安装之后，来源/作用域/内容哈希/阶段状态/目录版本全部由插件在事件发生的当口直接采集；安装之前的历史，用日志内容反算 + 当前注册表 as-of 回填。目标是需求稿 §8 的每一项都落在"直接记录 / 采集记录 / 推定"里，只有两项留"推定"。

---

## 0. 决策摘要

1. **两条证据源**：① 会话日志（全量历史，只读）；② **实时采集器**（安装后新事件，由插件在 `session/event` 上旁路记录）。合并规则：采集记录 > 日志记录 > 推定。
2. **内容标识不是缺口**：已加载技能的正文就在 `tool/result` 里，直接 hash 即可得到历史版本的内容指纹；配合每次加载的哈希序列，可以还原"这个 skill 改过几版、每版首次出现于哪次会话"。
3. **来源/作用域**：历史用资源头（`Base directory` / `managed by provider`）+ 路径前缀规则反推；安装后由注册表快照直接给出 `provider`、`source`（`user-dsh` / `project-dsh` / `bundled` / `custom` / `runtime`）、`path`、`resourceBase`。
4. **任务阶段**：没有"阶段"事件，但有状态——`plan/mode`、`todo/write`、turn/step 边界、工具序列。安装后由采集器在每次加载的瞬间把状态快照写下来（计划模式是否开启、todo 清单、上一条助手文本），归类仍标"推定"，但原始状态是"采集记录"。
5. **触发率分母**：目录是完整替换的（`update:true`），安装后每个目录版本都有哈希快照，分母精确；用户 `/name` 加载不在目录里时，单列"目录外触发"。
6. **总结分两层**：默认确定性模板（数字全部可回跳，因果词黑名单，单测扫描）；**可选模型归纳**按钮（按需、缓存、标注模型与输入事实，失败回退模板），不默认自动跑。
7. **子会话**：`origin:'subagent'` + `delegationDepth` 精确识别，算进父任务并标注；总览提供"排除子会话"开关。
8. **证据四级**：采集记录 / 直接记录 / 推定 / 不可观察。全站胶囊标签，"推定"必须带依据，永不写"导致/带来/促成"。
9. **零构建**：宿主 `index.js`（Node ESM），客户端 `client.js`（`window.__ModuleLoader__.load` + `React.createElement`），无打包步骤；改文件 → 宿主按 mtime 热加载，客户端调 `ctx.clientModules.rebuilt(id)` 重发。
10. **两级索引**：`manifest.json`（轻摘要，驱动总览与画像）+ `sessions/<id>.json`（按需读取的完整时间轴）；按 `revision` 增量刷新。
11. **隐私**：所有数据只落在本机 `$DSH_HOME/skill-insight/`，不上传；API 同源、只读；不写会话事件。

---

## 1. 可实现性总览（需求稿 §8 → 本方案）

| 需求 | 能力 | 证据等级 | 落点 |
|---|---|---|---|
| §8.1 会话数/候选数/触发/加载/成功失败 | 日志 | 直接 | 总览 |
| §8.1 重复加载 | 内容哈希 + 调用序列 | 直接 | 总览/实例 |
| §8.1 无可见活动 | 结果后到 turn 结束的助手/工具动作 | 直接 | 实例 |
| §8.1 按时间/项目筛选、趋势 | 日志 header + 时间 | 直接 | 总览 |
| §8.1 常见顺序与共同出现 | 同会话实例序列 | 直接 | 总览 |
| §8.1 候选未触发名单 | 目录条目 − 触发集合 | 直接 | 总览 |
| §8.1 整体文字总结 | 模板 / 可选模型归纳 | 推定（生成） | 总览 |
| §8.2 名称/描述 | 目录 + 日志 | 直接 | 画像 |
| §8.2 来源/作用域 | 采集：注册表 `provider/source`；历史：资源头+路径 | 采集 / 推定 | 画像 |
| §8.2 版本或内容标识 | 内容哈希（从日志正文算）+ frontmatter `version`（若有） | 直接 | 画像/实例 |
| §8.2 曝光会话数与触发率 | 目录哈希快照 + 触发集合 | 直接 | 画像 |
| §8.2 触发来源分布 | `tool/call` vs `skill-invocation` | 直接 | 画像 |
| §8.2 常见场景 | 会话标题+首条用户消息聚类 | 推定 | 画像 |
| §8.2 任务阶段分布 | 状态快照 + 分类器 | 采集(状态)+推定(归类) | 画像 |
| §8.2 后续行为/工具/产物 | 实例窗口内工具序列 + `workspace/changes` | 直接 | 画像 |
| §8.2 共同出现 | 同会话共现 | 直接 | 画像 |
| §8.2 注入字符/token/耗时 | `result.message` 长度 + `tokenMeter` 估算 + 毫秒差 | 直接/估算 | 画像/实例 |
| §8.3 会话总结/一句话摘要 | 模板 / 可选模型归纳 | 推定（生成） | 会话 |
| §8.3 共同时间轴（轮次·步骤·阶段） | turn/step + 实例 + 压缩点 | 直接 | 会话 |
| §8.3 区间空白标注 | 无 skill 的 turn 区间 | 直接 | 会话 |
| §8.4 触发背景 | 上一条用户消息 + 调用前助手文本 + 工具参数 | 直接 | 实例 |
| §8.4 内容进入 | 资源头 + 正文长度 + 哈希 + 何时被压缩 | 直接 | 实例 |
| §8.4 参与过程 | 后续工具/助手动作/产物 | 直接 | 实例 |
| §8.4 作用位置 | 阶段状态 + 影响到的工具/文件 + 压缩淘汰 | 采集/推定 | 实例 |
| §8.4 观测结论 | 模板与计数 | 推定（生成） | 实例 |

图例：直接＝日志里有；采集＝安装后由插件当场记下；推定＝规则/模型归类；不可观察＝确实不存在。

**与 v1 的差别**：v1 把"来源/作用域/版本/阶段状态"列为硬缺口；v2 把其中三项变成"历史可反算、未来可采集"，只剩**任务类型**和**阶段归类**两项必然带推定，且都能升级为模型归纳（可选、标注）。

---

## 2. 证据来源 A：日志字段映射

事件类型与字段（0.2.1-rc.5 实测）：

| 事实 | 事件 | 字段 |
|---|---|---|
| 候选曝光 | `user/message`，`source.kind='skill-catalog'` | `entries[{name,description}]`、`update?` |
| 用户显式触发 | `user/message`，`source.kind='skill-invocation'` | `name`、`form:'instructions'` |
| 模型触发 | `tool/call` | `name='skill'`、`arguments`（JSON 字符串，取 `name`） |
| 加载结果 | `tool/result` | `message.content`（渲染文本）、`error{name,code,reason}`、`message.source.callId` |
| 内容正文 | `tool/result` 文本 | `<skill_instructions>…</skill_instructions>` 之间即原文 |
| 资源头 | 同上 | `<skill_resources>` 内 `Base directory for this skill: <path>` 或 `Resources for this skill are managed by provider "<x>".` |
| 耗时 | call/result | 两个事件的 `time` 差（毫秒） |
| 助手意图 | `assistant/message` | 文本块（调用前最近一条） |
| token | `assistant/message` | `usage{inputTokens,outputTokens,…}` |
| 阶段状态 | `plan/mode`、`todo/write` | `{active}`、`{todos[]}` |
| 压缩淘汰 | `compaction/summary|prune` | `shadowedSeqs[]`、`shadowedTokenCount` |
| 文件产物 | `workspace/changes` | `files[]`、`added/deleted` |
| 会话身份 | 日志首行 header | `id,cwd,createdAt,parentSession,origin,delegationDepth` |
| 标题 | `session/title` | `{title,source}` |

约束：
- 目录消息只在 digest 变化时发布，`update:true` 表示**完整替换**；条目行格式 ``- `name`: description``。
- `tool/result` 只存渲染后的 message，**不存结构化 value**；`provider/resourceBase` 要靠文本或采集。
- 日志是**多帧 zstd 拼接**，必须按 `28 b5 2f fd` 逐帧解压。
- `filterEvents` 不能按工具名过滤，需整读会话事件（`readSession`）。

## 3. 证据来源 B：实时采集器（新增，核心）

### 3.1 挂点

```js
export function apply(ctx) {
  const capture = new CaptureStore(ctx)
  ctx.on('session/event', (session, event) => capture.observe(session, event))
  ctx.on('session/disposed', (session) => capture.flush(session.id))
  ctx.effect(() => () => capture.disposeAll())
}
```

`session/event` 是全局 Cordis 事件（`packages/core/session/src/index.ts:74`，参数 `(session, event)`；product-analytics 已是同类先例）。它覆盖**所有会话**（含子会话），在事件提交时同步触发。

### 3.2 关心的事件与动作

| 事件 | 动作 |
|---|---|
| `user/message` + `skill-catalog` | 抽 entries、算目录哈希；若哈希新 → `ctx.skills.list({cwd})` 快照注册表，写 `registry/<hash>.json` + 一行 `catalog` |
| `user/message` + `skill-invocation` | 写 `invoke` 行（name、seq、time） |
| `tool/call` name='skill' | 解析参数名；`ctx.skills.get(name,{cwd})`（含 provider/source/path/resourceBase/content/metadata）；sha256(content)；stat 文件取 mtime/size；快照 planMode/todo/上一条助手 seq；写 `load` 行 |
| `tool/result`（匹配 callId） | 写 `result` 行（ok/error/ms/chars） |
| `plan/mode`、`todo/write` | 更新内存态（供下一次 `load` 快照） |
| `compaction/summary|prune` | 写 `compact` 行（shadowedSeqs） |
| `turn/end` / dispose | 落盘 flush |

### 3.3 落盘格式

`$DSH_HOME/skill-insight/capture/<sessionId>.jsonl`，每行一个 JSON，逐会话串行 append，失败只 warn 不抛：

```json
{"t":"catalog","seq":12,"time":1762860000123,"turn":1,"step":1,"hash":"9d2f…","update":false,"entries":[["genui","正文摘要…"]]}
{"t":"invoke","seq":40,"time":1762860100000,"name":"panorama"}
{"t":"load","seq":57,"time":1762860200000,"turn":3,"step":1,"callId":"call_a1","name":"genui",
 "provider":"filesystem","source":"user-dsh","path":"C:/Users/x/.dsh/skills/genui/SKILL.md",
 "resourceBase":{"kind":"directory","path":"C:/Users/x/.dsh/skills/genui"},
 "contentHash":"4ab1…","chars":36400,"bytes":37120,"mtime":1762800000000,
 "metadata":{"version":"1.3"},"planMode":false,"todos":[["写文档","completed"]],
 "precedingAssistantSeq":56}
{"t":"result","seq":58,"time":1762860201421,"callId":"call_a1","ok":true,"ms":1421,"chars":37120}
{"t":"compact","seq":120,"time":1762860900000,"kind":"summary","shadowed":[57,58],"shadowedTokens":9800}
```

- `registry/<hash>.json`：`{hash, at, cwd, skills:[{name,provider,source,path,whenToUse?,resourceBase?,metadata?}]}`，按哈希去重，通常几十 KB，全库预计 < 5 MB。
- 采集开始的元信息：`capture/_meta.json {installedAt, pluginVersion}`。

### 3.4 保证与边界

- **不阻塞会话**：所有 IO 走队列，`void` 调用，异常吞掉并记 warn；绝不 `await` 在事件处理器里造成提交延迟。
- **幂等**：按 `(sessionId, seq, t)` 去重；重复事件（重放）只覆盖不追加。
- **覆盖边界**：安装前已存在的会话没有采集记录，索引时自动回退到日志派生；UI 上以"采集期自 <日期>"说明。
- **会话延续**：监听是全局的，安装后已打开的会话后续事件同样会被采集。
- **不写日志**：采集数据全部独立存放，遵守"禁止 append 新事件类型"。
- **敏感性**：只记路径与哈希，不复制正文（正文日志里已有）。

---

## 4. 五处缺口的"塑造"方案

| 缺口 | 安装前（历史） | 安装后（采集） | 等级 |
|---|---|---|---|
| 来源/作用域 | 资源头 + 路径前缀：`<cwd>/.dsh/skills/*`→project-dsh；`.agents/skills`→project-agents；`~/.dsh/skills`→user-dsh；`~/.agents/skills`→user-agents；`profiles/*/node_modules`→bundled；provider 文案→provider 名 | `ctx.skills.get()` 直接给 `provider`、`source`、`path`、`resourceBase` | 历史：推定（高置信）/未来：采集 |
| 版本/内容标识 | 从 `tool/result` 正文算 sha256，得**历史真实内容哈希**；同一 skill 的哈希序列＝版本演化 | 采集时再算一次哈希 + `metadata.version` + 文件 mtime | 直接 / 采集 |
| 任务类型 | 标题 + 首条用户消息 + 工具画像 → 规则分桶（11 档） | 同左（无原始事件可采） | 推定；可点"AI 归纳"升级 |
| 任务阶段 | `plan/mode` + `todo` + turn/step + 工具序列 → 六档 | 调用瞬间的 planMode/todo/助手文本快照 | 状态：采集/直接；归类：推定 |
| 触发率分母 | 目录条目集合（完整替换语义）；用户 `/name` 不在目录→单列"目录外" | 每个目录版本有哈希与注册表快照，分母精确到版本 | 直接 |
| 文字总结 | 模板（数字可回跳） | 模板；可选模型归纳（按需、缓存、标注） | 推定（生成） |

真正"不可观察"只剩两类，且都只影响历史：
1. 安装前**未加载**技能的正文与版本（只见过名字和描述）。
2. 安装前任何技能的注册表原始元数据（可用路径规则高置信反推，但非原始值）。

---

## 5. 数据模型

```
$DSH_HOME/skill-insight/
  _meta.json                  {schemaVersion, installedAt, pluginVersion}
  manifest.json               索引清单（轻摘要）
  sessions/<id>.json          单会话完整分析
  capture/<id>.jsonl          实时采集（安装后）
  capture/registry/<hash>.json 注册表快照
  cache/ai/<hash>.json        模型归纳缓存
```

### 5.1 manifest.json

```json
{
  "schemaVersion": 2,
  "builtAt": 1762861000000,
  "captureSince": 1762860000000,
  "sessions": [{
    "id":"session-…","title":"…","cwd":"…","project":"dsh-skills-sensing",
    "createdAt":1762850000000,"updatedAt":1762860000000,"revision":42,
    "origin":"subagent|null","parent":"session-…|null","depth":0,
    "turns":12,"caps":["model","user"],
    "catalog":{"versions":2,"chars":8200,"lastSeq":90},
    "loads":3,"failures":0,"duplicates":0,"noActivity":0,
    "skills":["genui","panorama"],
    "taskType":{"label":"前端实现","confidence":"中","basis":"title+first-user"},
    "captured":true
  }],
  "skills": [{
    "name":"genui","description":"…","source":"user-dsh","provider":"filesystem",
    "versions":2,"firstSeen":1762800000000,"lastSeen":1762860000000,
    "exposures":9,"sessions":9,"loads":5,"failures":0,"duplicates":1,
    "charsAvg":36400,"tokensAvg":10400,"msAvg":1200
  }],
  "totals":{"sessions":44,"skills":12,"loads":28,"failures":0,"chars":481000}
}
```

### 5.2 sessions/<id>.json

```json
{
  "schemaVersion":2,
  "session":{"id":"…","title":"…","cwd":"…","createdAt":…,"origin":null,"parent":null,"depth":0},
  "timeline":[{"seq":12,"time":…,"type":"catalog","turn":1,"step":1,"label":"目录 v1（19 项）"},
              {"seq":57,"time":…,"type":"load","turn":3,"step":1,"skill":"genui","tier":"capture"},
              {"seq":120,"time":…,"type":"compact","turn":5}],
  "instances":[{
    "id":"i-57",
    "skill":"genui",
    "trigger":{"kind":"model","callId":"call_a1","args":"{\"name\":\"genui\"}","seq":57,"userSeq":50,"assistantSeq":56},
    "load":{"seq":57,"resultSeq":58,"ok":true,"ms":1421,"chars":37120,"tokensEst":10400,
            "contentHash":"4ab1…","provider":"filesystem","source":"user-dsh",
            "path":"…/genui/SKILL.md","version":"1.3","tier":"capture"},
    "moment":{"turn":3,"step":1,"planMode":false,"todos":[["写文档","completed"]],
              "userText":"把这份设计文档…","assistantText":"我先读一下 genui 的说明…"},
    "impact":{"nextAssistantSeq":60,"assistantExcerpt":"…","toolsAfter":["write","ops_bash"],
              "files":["docs/…md"],"compactedAt":120},
    "activity":"visible",
    "notes":["正文 36.4k 字符高于中位数 2.1 倍"]
  }],
  "summary":{"template":"…","ai":null}
}
```

### 5.3 合并规则

1. 采集有 `load@seq` → 用采集（`tier:'capture'`），日志只补 result 文本与结果。
2. 采集无 → 日志派生（`tier:'direct'`）；来源/作用域走 §4 规则（`tier:'derived'`）。
3. 两者都有哈希时校验：一致→可信；不一致→以日志正文为准并记 `notes`。
4. 未加载的候选：只有名字与描述，`tier:'direct'`（描述）＋ `tier:'unobservable'`（正文/版本）。

### 5.4 增量

- `sessionPersistence.stat(id)` → `{revision, eventCount, sizeBytes}`；`revision` 未变则跳过。
- 采集文件按 mtime 变化追加合并（只追加新 seq）。
- 刷新串行、可取消；首建走后台 job。

---

## 6. 指标口径

| 指标 | 定义 | 缺数据时 |
|---|---|---|
| 候选曝光 | 目录消息出现且条目含该 skill 的会话数；另有曝光次数 | — |
| 触发率 | 该 skill 在"目录内曝光会话"中至少被加载一次的会话 ÷ 曝光会话（分子限定目录内；`/name` 目录外单列） | 分母仅含已记录目录版本 |
| 加载失败率 | `error` 非空的 result ÷ 该 skill 全部 result | 无 result 记"未完成" |
| 重复加载 | 同会话内同一 skill 多次加载；子类：内容哈希相同=重复注入 | — |
| 无可见活动 | result 后到 `turn/end` 之间无助手文本、无工具调用 | — |
| 共同参与 | 同会话内与其它 skill 的共现次数（按会话计） | — |
| 上下文开销 | 注入字符数（result 文本长度）；token 用 `tokenMeter.estimateMessage` 估算；耗时＝result.time−call.time；被压缩时给 `shadowedTokenCount` | 历史缺 usage 时标"估算" |
| 趋势 | 按周聚合会话数/加载数/失败数 | — |

口径页固定展示图例：直接 / 采集 / 推定 / 不可观察 / 估算。

---

## 7. 分类器（推定）

### 7.1 任务阶段（六档）

输入信号：调用时刻的 `planMode`、`todos`、turn/step、调用前 6 个工具名、首条用户消息是否含"计划/方案/评审"。

| 档 | 判定 |
|---|---|
| 计划形成 | planMode=true，或最近 3 个工具为 plan 类/todo 写入 |
| 信息收集 | 前序工具以 read/grep/glob/web_search 为主 |
| 实现 | 前序工具以 write/edit/ops_bash 为主且已有文件写入 |
| 验证 | 最近工具为测试/构建/浏览器 |
| 收尾 | 前序有 deliverables/present 或 turn 接近结束且无新工具 |
| 不确定 | 证据不足（置信度=低） |

输出带 `confidence`（高/中/低）与 `basis`（命中的信号列表）。**状态是记录，归类是推定**，UI 同时显示两者。

### 7.2 任务类型（十一档）

前端实现 / 文档写作 / 代码审查 / 重构 / 调试 / 调研 / 数据分析 / 办公文档 / 图像视频 / 插件开发 / 其它。依据标题、首条用户消息、工具画像打分；置信度同规则。可点"AI 归纳"覆盖。

### 7.3 置信度

- 高：≥2 个独立信号且无冲突；
- 中：1 个强信号或 2 个弱信号；
- 低：仅 1 个弱信号 → UI 标"不确定"。

---

## 8. 摘要

### 8.1 模板（默认）

- 总览：`<n> 个会话、<m> 个技能出现候选目录；触发 <k> 次、加载 <l> 次（失败 <f> 次）。直接记录 <a> 项，推定 <b> 项，不可观察 <c> 项。`
- 画像：`在 <n> 个会话曝光，<m> 个会话触发；最常见阶段：<phase>（<x> 次，置信<c>）。平均注入 <chars> 字符（约 <token> tokens），中位耗时 <ms>ms。`
- 会话：`本会话共 <t> 轮，<s> 个技能被加载 <l> 次；主要阶段 <phase>；触发后 <x> 次工具调用、<y> 个文件被修改。`
- 实例：五段各一句，数字均带引用。

模板规则：只用名词与计数；禁词 `导致|带来|促成|因为|所以|证明|说明|显著提升`；单测扫描模板与渲染文本。

### 8.2 模型归纳（可选，按需）

- 入口：会话页/实例页/画像页"AI 归纳"按钮；设置里可开"打开会话时自动生成"（默认关）。
- 模型：`config.ai.provider/model`，未配置时取该会话最后一条 `model/selection`，再退回 `ctx.llm.listProviders()[0]`。
- 输入：**只给已抽取的事实**（模板文本 + 证据列表 + 关键片段），不给原始日志。
- 输出：JSON `{text, claims:[{claim, evidenceSeqs}]}`；无证据的 claim 丢弃。
- 缓存：`cache/ai/<sha256(facts+model)>.json`；换模型或事实变化才重跑。
- 标注：`模型归纳 · <model> · <时间>`，旁边"查看输入"。
- 失败/超时/解析失败：保留模板，页面提示，不重试轰炸。

---

## 9. 架构与接口

### 9.1 包结构

```
dsh-skill-insight/
  package.json          # dsh.bundle.patch + dsh.client + exports + locale
  cordis.patch.yml
  index.js              # 宿主：apply(ctx, config)
  lib/capture.js        # 采集器
  lib/parse.js          # 日志解析（zstd 多帧）
  lib/analyze.js        # 单会话分析（实例/时间轴/哈希）
  lib/merge.js          # 采集×日志合并
  lib/index-store.js    # manifest/增量/锁
  lib/metrics.js        # 聚合口径
  lib/classify.js       # 阶段/类型
  lib/summary.js        # 模板 + 禁词
  lib/ai.js             # 可选模型归纳
  lib/api.js            # HTTP 路由
  lib/paths.js          # $DSH_HOME 解析
  client.js             # 整页 + 侧栏图标 + 视图
  locale/zh.json,en.json
  assets/icon.svg
  test/*.mjs             # node:test
```

### 9.2 宿主插件

```js
export const inject = ['webServer', 'sessionQuery', 'skills']
export const Config = z.object({
  capture: z.boolean().default(true),
  refresh: z.union(['on-demand','manual']).default('on-demand'),
  ai: z.object({ enabled: z.boolean().default(true) }).default({}),
})
export function apply(ctx, config) { /* 注册路由 + 采集 + 索引 */ }
```

- 稳定身份：`ctx.effect` 卸载所有监听/路由。
- 热加载：开发模式下 `apply` 前检查 `index.js`/`lib/*.js` 的 mtime，变化则重读 ESM 模块（用 `import(url + '?v=' + mtime)`）；生产模式可关。
- 不做：不注册工具、不写会话、不调 `ctx.tools`。

### 9.3 HTTP（前缀 `/api/dsh-skill-insight`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/status` | 版本、采集起点、索引状态、计数、AI 配置 |
| POST | `/refresh` | `{mode:'incremental'|'full'}` → `{jobId}` |
| GET | `/job?id=` | 进度 `{state,done,total,current}` |
| GET | `/overview?from=&to=&project=&excludeSubagents=` | KPI、趋势、阶段分布、排名、未触发名单、总结 |
| GET | `/skills?…&sort=` | 画像列表 |
| GET | `/skill?name=` | 单 skill 画像（版本序列、阶段、共现、行为） |
| GET | `/sessions?…` | 会话列表 |
| GET | `/session?id=` | 会话时间轴 + 实例 + 空白区间 + 总结 |
| GET | `/instance?session=&id=` | 五段详情 + 证据链 |
| POST | `/ai/summarize` | `{scope,id,force?}` → `{text,model,cached}` |
| POST | `/dev/rebuild` | 开发用：`ctx.clientModules.rebuilt(id)` |
| GET | `/export?session=` | 证据 JSON 下载 |

所有读接口同源、无写副作用；参数非法返回 400，索引未就绪返回 503 + `{state}`。

### 9.4 性能预算

- 首建 188 会话/67MB：解析 < 8s（流式逐帧，仅保留关心字段），manifest < 3MB。
- 增量：只读 revision 变化的会话，< 300ms。
- 页面首屏 < 300ms；单会话详情 < 100ms（读文件）。
- 采集写入：每事件 < 1ms（内存缓冲，1s flush）。

---

## 10. 客户端

- 挂载：`main`（`key` = `sidebar.panellist` 的 `id`，如 `skill-insight`）+ `sidebar.panellist`（SVG 图标，`order` 取 30）。
- 路由：`#/overview`、`#/skills`、`#/skill/<name>`、`#/sessions`、`#/session/<id>`、`#/instance/<sid>/<instId>`。
- 视图：
  - 总览：采集期提示条、KPI、趋势、阶段分布、Top 技能、未触发候选、总结、刷新/进度。
  - 画像：基本信息（来源/作用域/版本序列）、触发率、触发来源、阶段分布、后续行为、共现、实例列表。
  - 会话：一句话摘要、时间轴（轮次/步骤/阶段/实例/压缩点）、空白区间灰条、实例卡片。
  - 实例：五段 + 证据胶囊 + 原始事件回跳。
  - 设置（页内抽屉）：采集开关、AI 开关与模型、刷新、导出。
- 数据刷新：进入视图拉一次；`/refresh` 后 2s 轮询 `/job` 到完成再重拉；无 SSE。
- 样式：只用 `--dsw-*` token；表格/胶囊/时间轴用原生 div + CSS；不依赖 UI 组件库。
- i18n：`ctx.locale.register('dsh-skill-insight', {zh,en})`；文案全走 `t()`。
- 空态：无数据时显示"还没有会话数据，点刷新开始索引"；索引中显示骨架屏。

---

## 11. 边界情况

1. 目录只在变化时发布：曝光会话数按会话去重，不按条数。
2. 目录 `update:true` 是完整替换：分母取每个版本当时的条目集合；同一会话多个版本取并集。
3. 用户 `/name` 加载 userInvocable-only 或已移出目录的 skill：计"目录外触发"，不进触发率分子，单独列表。
4. 子会话：计入父任务，标"子会话"；总览可排除；父会话的"共同参与"不合并子会话的实例（避免重复计数），另给"含子会话"口径。
5. fork：按 `inheritedEventCount` 截断，继承事件不重复计入子会话。
6. 一次 turn 内多次加载同一 skill：重复加载；窗口合并到同一实例组，但保留每次记录。
7. 内容为空：`error` 或正文长度 < 20 → 标"空内容"。
8. 加载后立即压缩：`shadowedSeqs` 命中即标"注入后即被压缩"。
9. 会话无标题：显示 `cwd` 尾段 + 时间。
10. 日志损坏：跳过并在 status 计数，不阻断整体索引。
11. 时区：全部本地时区显示，存储用 epoch ms。
12. 同名 skill 来源不同：以 registry 胜出者为准（`ctx.skills.get` 语义），画像页注明"同名多来源"。
13. 采集文件损坏/半行：逐行容错，坏行计数。
14. 插件卸载后重装：保留数据，`_meta` 更新安装时间；采集起点不变。
15. 跨项目：`cwd` 分组，未知 cwd 归"未命名项目"。

---

## 12. 测试计划

- 单测（node:test）：zstd 多帧解析、目录条目抽取、资源头解析、内容哈希稳定、阶段/类型分类器、模板禁词、合并优先级、指标计算。
- fixtures：从真实日志截 3 个小会话（含 1 个失败、1 个重复、1 个子会话），放 `test/fixtures/`，断言与手算一致。
- 采集测试：mock `session/event` 序列，断言 JSONL 行与注册表快照；重复事件幂等；异常不抛。
- 交叉校验：对 188 个真实会话，索引器 vs 独立扫描脚本（`scan-skills.mjs`）对比目录条数（74）、加载次数（28）、失败（0）、字符总和（571469 / 481000）。
- HTTP 集成：路由状态码、参数校验、索引未就绪 503。
- 客户端冒烟：页面挂载、六个路由、空态、loading、错误态；用无头浏览器截图人工核对（可选）。
- 回归：AI 归纳关闭时零网络请求。

---

## 13. 验收映射（需求稿 §12 的 15 条 → 位置）

| # | 需求 | 验收位置 |
|---|---|---|
| 1 | 跨会话总览可读 | 总览首屏 |
| 2 | 候选/触发/加载/失败数字一致 | 总览 KPI |
| 3 | 单 skill 画像完整 | 画像页 |
| 4 | 单会话轨迹可读 | 会话时间轴 |
| 5 | 单次实例五段齐全 | 实例页 |
| 6 | 证据等级可见 | 全站胶囊 |
| 7 | 缺失显式说明 | 空值 + 说明文案 |
| 8 | 不出现因果表述 | 单测扫描 |
| 9 | 子会话标注 | 会话/实例标签 |
| 10 | 重复/失败/空/无活动可查 | 实例徽标 |
| 11 | 上下文开销可见 | 实例/画像 |
| 12 | 触发率口径可解释 | 画像口径提示 |
| 13 | 全量下钻 | 数字均可点 |
| 14 | 空状态可操作 | 空态页 |
| 15 | 本地运行、不联网（AI 关闭时） | 测试 |

---

## 14. 实施步骤（确认后按序执行）

1. **骨架**：包目录、manifest、patch、宿主 apply、空页面看到侧栏图标。
2. **采集器**：`session/event` 旁路、注册表快照、JSONL、flush/幂等；用真实会话验证能写出 load 行。
3. **解析器**：多帧 zstd、事件抽取、内容哈希、资源头解析；单会话 JSON。
4. **合并与索引**：manifest、增量 revision、后台 job、API 全套。
5. **总览**：KPI/趋势/阶段/排名/未触发/总结。
6. **画像**：版本序列、触发率、行为、共现。
7. **会话**：时间轴、空白区间、实例卡。
8. **实例**：五段、证据、跳转。
9. **打磨**：空态、i18n、性能、15 条验收、真实数据交叉校验、AI 归纳（最后接）。

每步以"能在真实数据上看到"为完成标准；完成后即安装到本机 profile 验证。

---

## 15. 风险与回退

| 风险 | 影响 | 回退 |
|---|---|---|
| `session/event` 在插件作用域收不到 | 采集失效 | 退回纯日志回填；页面标"无采集" |
| 采集写入拖慢提交 | 会话卡顿 | 全内存 + 定时 flush；异常吞 |
| 注册表在调用瞬间已被替换 | 元数据偏差 | 记录 `at` 时间；与日志哈希不符时以日志为准 |
| 首建太慢 | 首次体验差 | 后台 job + 进度；先出总览再补详情 |
| client bundle 不刷新 | 改前端不生效 | `/dev/rebuild` + 重启 |
| 日志格式升级 | 解析失败 | 版本探测 + 降级提示，不崩 |
| 模型归纳胡说 | 信任受损 | 默认模板；AI 只按需、带证据、可关 |

---

## 16. 本版明确不做

- 不改 dsh 核心、不新增会话事件类型、不注册工具。
- 不做实时监控大盘（按需刷新）。
- 不做技能质量评分、A/B、推荐替换。
- 不修改任何 skill 文件。
- 不还原模型隐藏推理；不声称因果。
- 不上传任何数据；不做跨机器同步。

---

## 17. 确认点

1. **采集层**：接受"安装后由插件旁路记录注册表元数据/内容哈希/阶段状态"，历史仅回填（页面明确标注采集起点）。
2. **AI 归纳**：默认关、按需按钮触发、带证据、可缓存；接受吗？
3. **证据标签**：采集记录/直接记录/推定/不可观察 四级，颜色区分。
4. **子会话**：计入父任务并标注；总览可一键排除。
5. **总结形态**：模板为主，数字可回跳；AI 只做"更好读"，不改数字。
6. **范围**：先做本机 web profile 单页插件，不做独立 App、不做多用户。

确认后我按 §14 顺序开发到成品，中途不再询问；遇到偏差以真实日志与 fixtures 自测定位。
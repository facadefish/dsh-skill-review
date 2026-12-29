# 架构

本文描述当前数据流、技能分档、模块边界、存储和宿主集成。运行时行为以 `src/` 与测试为准。

## 1. 目标与数据流

产品目标是把本机技能事实转成可解释的保留、修复和精简排查依据。

```text
DSH 会话日志（只读）                当前技能注册表（各 cwd 快照并集）
        │                                      │
        ▼                                      │
[Adapter] RFC 8878 多帧解码 / Worker 并行        │
        │                                      │
        ▼                                      ▼
[Core] parse / record / catalog / instances → skillAggregates()
        │                                      │
        │                                 classifySkill()
        │                                      │
        ▼                                      ▼
[Storage] node:sqlite 派生索引 ← buildManifest（合并历史与当前注册表）
        │
        ▼
[Host] HTTP + SSE / Cordis Service / 可选只读 Agent 工具
        │
        ▼
[Consumers] DSH 工作台 / 右侧栏 / 配置卡 / CLI / 脱敏报告
```

核心文件：

- `src/schema/telemetry.ts`：公开类型、运行时常量和 manifest 校验。
- `src/core/metrics.ts`：唯一技能与会话聚合入口，累计曝光、调用、失败和 `catalogChars`。
- `src/core/recommendations.ts`：唯一分档、原因和行动排序入口。
- `src/core/views.ts`：总览、列表、详情和下钻响应，不另写分档公式。
- `src/host/registry.ts`：按 cwd 保存快照，并提供当前并集。
- `src/storage/indexer.ts`：增量索引、首轮注册表等待和原子提交。
- `src/client/`：只渲染 API 事实与稳定代码，不在浏览器重新分类。

## 2. 分档契约

`classifySkill()` 使用 `exposures / loads / userLoads / completed / failures`，阈值 `MIN_EXPOSURE_SESSIONS_FOR_REVIEW = 5`：

1. `repair`：`failures > 0`。
2. `review`：模型和用户调用均为 0，且 `exposures >= 5`。
3. `observe`：零调用但曝光不足 5；或有调用但 `completed = 0`。
4. `unexposed`：零调用且 `exposures = 0`。
5. `keep`：其余有已完成调用且无失败的情况。

每行返回 `advice = { disposition, reason }`。`reason` 是稳定英文代码，客户端查中英文文案。分档不是评分：`review` 表示达到精简排查条件，`keep` 表示存在使用证据，`unexposed` 表示没有目录证据。

## 3. 指标与成本

- 曝光 `catalog` 与加载 `load` 是两种事实。
- `loads` 只算模型调用，`userLoads` 单独算用户显式调用。
- `triggerRate = inCatalogTriggeredSessions / exposureSessions`；`failureRate = failures / completed`。
- 分母为 0 时比率为 `null`，界面显示「不可获得 / Unavailable」。
- `catalogChars` 累计每条目录事件中技能名称与描述的 JS 字符长度，包括重复目录事件；不含目录框架，不估算 token。
- `reviewCatalogChars` 只汇总 `review` 档的 `catalogChars`，不是确定可节省量。
- `registered=true` 表示技能在任一当前 cwd 注册表快照中，不表示历史来源，也不用于证明其他技能已卸载。

## 4. 当前注册表合并

`buildManifest()` 先为当前注册表行建立聚合，再读取历史记录：

- 注册表独有行的计数为 0，进入 `unexposed`，来源证据为 `fact('registry')`。
- 历史有、当前快照没有的行仍保留，`registered=false`。
- 首轮索引等待首个注册表快照，避免第一次打开遗漏未曝光技能。
- 后续快照变化触发增量清单刷新，不改变原始日志，也不重新生成历史实例。
- 筛选和单技能详情从 manifest 恢复当前注册行，保证过滤后集合一致、注册表独有详情可达。
- 独立 CLI 没有宿主注册表，只使用日志。

## 5. API 与客户端

`GET /overview` 返回：

```text
summary: { skills, registered, counts, reviewCatalogChars }
queues:  { review, repair, keep, unexposed }
rules:   { minExposureSessions }
```

`GET /skills` 支持 `disposition=repair|review|observe|unexposed|keep`，默认 `sort=action`，也支持 `catalogChars` 等排序。`GET /skill` 使用同一聚合，保留描述版本与实例证据。

总览不再返回旧 KPI、周趋势或项目分布；单技能响应不再返回周趋势和共同加载。会话、实例和对照视图继续提供原始复核证据。Cordis Service 的 `getReviewCandidates()` 与 Agent 工具的 `review` action 读取同一队列。

## 6. 存储与升级

```text
<dshHome>/skill-review/
  index.sqlite            node:sqlite WAL 派生索引
  capture/<id>.jsonl      旁路采集，只追加
  runtime-overrides.json  设置卡实时覆盖项
  token                   可选 Bearer token（0600）
```

`INDEX_SCHEMA_VERSION = 7`，写入 SQLite `PRAGMA user_version`。版本不匹配时清空派生表并全量重建，不维护双读迁移。原始会话日志从不修改。

## 7. 不可破的不变量

1. 会话日志只读；采集只追加到 `<dataDir>`。
2. 曝光与加载分离，模型调用与用户调用分离。
3. 目录版本按目录内容哈希判定，失败只在带 `error` 时计数。
4. 同一事实只有一个字段名、一个公式、一处定义；分档只能来自 `classifySkill()`。
5. 比率带分子分母，分母为 0 不可获得。
6. 证据与分档原因是稳定代码，中英文案只在客户端查表。
7. 不打黑盒分、不调用模型生成运行时结论、不自动修改用户文件。
8. 零曝光不得进入 `review`；证据不足和 pending 不得伪装成保留或精简结论。
9. schema 变化即干净重建；索引提交保持原子性。

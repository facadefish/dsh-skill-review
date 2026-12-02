# 克制观察器与事实语义修复实施计划（已执行，归档）

> **历史文件。** 这是 0.3.0 的施工计划，逐步指令已全部执行完毕；保留它只为追溯当时的拆解方式。
> 「为什么这样做」看 [决策记录](../decisions/2026-11-25-observer-facts.md)，
> 「实际落地了什么」看 [CHANGELOG](../../CHANGELOG.md) 的 0.3.0 段。

> **当时的使用说明：** 执行者被要求使用 `superpowers:subagent-driven-development`（推荐）或
> `superpowers:executing-plans`，按 Task 逐个执行，并用 `- [ ]` 勾选框跟踪进度。该指令已随计划执行完毕而失效，
> 现在不要照做。

**Goal:** 将插件收敛为只做本地事实观察的 0.3.0，修复目录时刻、采集覆盖、指标、证据和单代码库兼容问题。

**Architecture:** 按 `seq` 重放目录状态，在实例上保存调用时目录关系；以同一指标层服务所有 API，以内存规范记录服务查询。删除 AI、分类和双版本分发，保留 JSON、零构建、现有视觉和只读日志。

**Tech Stack:** Node >=24.9、原生 ESM、node:test、React.createElement、zstd JSONL、GitHub CLI。

## Global Constraints

- 只做观察器；禁止技能评分、优化建议、A/B 评价、模型总结和自动决策。
- 插件版本 `0.3.0`；`SCHEMA_VERSION = 3`；宿主 `>=0.2.1-rc.2 <0.3.0`；Node `>=24.9`。
- 不新增运行时依赖，不引入构建链或数据库；原始会话日志只读，测试只写 `.tmp/`。
- 保留 `link:` 与手动 `npm pack` 安装；不执行 `npm publish`，不合并远端 PR。
- 两份 `docs/specs/2026-11-12-*` 原规格不改；`scan-skills.mjs` 的哈希口径属于本次明确修复范围，改后重算 `tests/fixtures/frozen-baseline.json`。
- 鉴权四类场景、隐私检索、`docs/design/` 未跟踪文件均不得破坏或删除。
- 真实 dsh 0.2.1 与 0.2.2 验证是通过门槛；当前机器未发现 `dsh` CLI，缺少真实环境时 PR 必须为 Draft。
- 每个任务完成后运行所列测试并提交；不要跨任务顺手重构。

## File Map

- Create `src/lib/catalog.js`：目录哈希、目录快照重放、调用时目录关系、republish。
- Create `src/lib/text.js`：`excerpt()` 等纯文本辅助，避免 parse/instances 循环依赖。
- Create `src/lib/instances.js`：实例构建、实例计数、时间线和空白段。
- Create `src/lib/record.js`：采集覆盖、日志/采集合并、记录瘦身。
- Create `src/lib/evidence.js`：稳定证据代码及构造函数。
- Create `src/lib/views.js`：总览、技能、会话、实例的响应组装。
- Modify `src/lib/parse.js`：只保留字段解释和 `analyzeSession()`。
- Modify `src/lib/metrics.js`：唯一跨实例、跨会话指标定义。
- Modify `src/lib/registry.js`：按 cwd 快照和完整身份指纹。
- Modify `src/lib/indexer.js`：原子任务、恢复、内存记录集。
- Modify `src/lib/api.js`：仅 HTTP、路由和鉴权。
- Modify `src/lib/capture.js`：按 cwd 读取注册表，不写全量快照目录。
- Modify `src/client.js`：新事实字段、证据组件、语义视图类；删除 AI/分类。
- Delete `src/lib/ai.js`、`src/lib/classify.js`、`legacy/`、`install/`、`tools/` 及对应测试和过期分发文档。
- Modify README、架构、兼容性、隐私、AGENTS、CHANGELOG、NOTES 和冻结扫描器。

---

### Task 1: 目录状态与 republish

**Files:**
- Create: `src/lib/catalog.js`
- Create: `tests/unit-catalog.test.mjs`
- Modify: `src/lib/parse.js`
- Modify: `scan-skills.mjs`
- Modify: `tests/fixtures/frozen-baseline.json`

**Interfaces:**
- Produces: `catalogAt(catalogs, compactions, seq, skillName) -> {status, catalogSeq, catalogHash}`，status 为 `in-catalog | outside-catalog | unobservable`。
- Produces: `republishCount(catalogs) -> number`。
- Later consumes: `instances.js` 为每个实例写入 `catalog`；`parse.js` 写入 `counts.republish`。

- [ ] **Step 1: 写目录反例测试**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { catalogAt, catalogDigest, republishCount } from '../src/lib/catalog.js'

const catalog = (seq, names, update = false) => ({
  seq, update, entries: names.map(name => ({ name, description: name })),
  hash: names.slice().sort().join('|'),
})
const invoke = (catalogs, name = 'alpha') => catalogAt(catalogs, [], 99, name)

test('调用时使用当时的目录，而不是会话并集', () => {
  assert.equal(invoke([], 'alpha').status, 'outside-catalog')
  assert.equal(invoke([catalog(1, ['alpha'])], 'alpha').status, 'in-catalog')
  assert.equal(invoke([catalog(1, ['alpha']), catalog(2, ['beta'], true)], 'alpha').status, 'outside-catalog')
  assert.equal(invoke([catalog(1, ['alpha'])], 'beta').status, 'outside-catalog')
})

test('后续非替换目录合并，替换目录才移除', () => {
  const state = invoke([catalog(1, ['alpha']), catalog(2, ['beta'])], 'alpha')
  assert.equal(state.status, 'in-catalog')
  assert.equal(state.catalogSeq, 2)
})

test('有效目录被压缩后候选状态不可观察', () => {
  const result = catalogAt([catalog(1, ['alpha'])], [{ seq: 2, shadowed: [1] }], 99, 'alpha')
  assert.deepEqual(result, {
    status: 'unobservable',
    catalogSeq: 1,
    catalogHash: catalogDigest([{ name: 'alpha', description: 'alpha' }]),
  })
})

test('republish 只计算相邻哈希变化', () => {
  assert.equal(republishCount([catalog(1, ['alpha']), catalog(2, ['alpha'], true)]), 0)
  assert.equal(republishCount([catalog(1, ['alpha']), catalog(2, ['beta']), catalog(3, ['alpha'])]), 2)
})
```

- [ ] **Step 2: 运行测试并确认红**

Run: `node --test tests/unit-catalog.test.mjs`
Expected: FAIL，错误为 `Cannot find module '../src/lib/catalog.js'`。

- [ ] **Step 3: 实现纯目录状态函数**

```js
import { sha256 } from './registry.js'

export function catalogDigest(entries) {
  const rows = entries.map(entry => `${entry.name}\u0000${entry.description ?? ''}`).sort()
  return sha256(rows.join('\n'))
}

export function republishCount(catalogs = []) {
  let count = 0
  for (let index = 1; index < catalogs.length; index += 1) {
    if (catalogs[index - 1].hash !== catalogs[index].hash) count += 1
  }
  return count
}

export function catalogAt(catalogs, compactions, seq, skillName) {
  let entries = new Map()
  let active = null
  for (const row of [...(catalogs ?? [])].sort((a, b) => a.seq - b.seq)) {
    if (row.seq >= seq) break
    if (!active || row.update === true) entries = new Map()
    for (const entry of row.entries ?? []) entries.set(entry.name, entry)
    active = { seq: row.seq, entries }
  }
  if (!active) return { status: 'outside-catalog', catalogSeq: null, catalogHash: null }
  const catalogSeq = active.seq
  const rows = [...active.entries.values()]
  const catalogHash = catalogDigest(rows)
  const shadowed = (compactions ?? []).some(row =>
    row.seq < seq && Array.isArray(row.shadowed) && row.shadowed.includes(catalogSeq))
  const status = shadowed
    ? 'unobservable'
    : active.entries.has(skillName) ? 'in-catalog' : 'outside-catalog'
  return { status, catalogSeq, catalogHash }
}
```

`parse.js` 从 `catalog.js` 导入 `catalogDigest` 与 `republishCount`，并用 `export { catalogDigest } from './catalog.js'` 保持现有测试的导入路径。删除 `analyzeSession()` 里 `if (source.update === true) republish += 1`，在返回 `counts` 前执行：

```js
const republish = republishCount(catalogs)
```

这样 Task 1 自身就能保持旧 parse 测试为绿，不把红灯留给 Task 2。

把 `scan-skills.mjs` 的 `digestOf()` 改为排序后的名称与描述拼接，并把每会话重发计算改为：

```js
const republish = s.catalogs.slice(1).filter((current, index) =>
  digestOf(s.catalogs[index].entries) !== digestOf(current.entries)).length
```

用以下命令只更新扫描器的冻结哈希，保留可选 `scan-result.json` 的原值：

```bash
node --input-type=module -e '
import fs from "node:fs"
import crypto from "node:crypto"
const file = "tests/fixtures/frozen-baseline.json"
const baseline = JSON.parse(fs.readFileSync(file, "utf8"))
const bytes = fs.readFileSync("scan-skills.mjs")
const row = baseline.frozen.find(row => row.path === "scan-skills.mjs")
row.sha256 = crypto.createHash("sha256").update(bytes).digest("hex")
row.bytes = bytes.length
fs.writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`)
'
```

- [ ] **Step 4: 运行测试并确认绿**

Run: `node --test tests/unit-catalog.test.mjs tests/unit-parse.test.mjs tests/guard-whitelist.test.mjs`
Expected: 全部 PASS；扫描器与 `analyzeSession()` 均已使用相邻哈希规则，冻结守卫接受更新后的基线。

- [ ] **Step 5: 提交**

```bash
git add src/lib/catalog.js src/lib/parse.js tests/unit-catalog.test.mjs scan-skills.mjs tests/fixtures/frozen-baseline.json
git commit -m "fix: replay catalog state at each invocation"
```

---

### Task 2: 实例目录关系与统一计数

**Files:**
- Create: `src/lib/instances.js`
- Create: `src/lib/text.js`
- Modify: `src/lib/parse.js`
- Modify: `src/lib/metrics.js`
- Modify: `tests/unit-parse.test.mjs`
- Modify: `tests/unit-metrics.test.mjs`
- Modify: `tests/e2e-corpus.test.mjs`

**Interfaces:**
- Consumes: `catalogAt()`、`republishCount()`。
- Produces: `countInstances(instances)` 返回 `{loads,userLoads,completed,pending,failures,duplicates,outsideCatalogLoads,unobservableCatalogLoads}`。
- Produces: 每个实例的 `catalog: {status,catalogSeq,catalogHash}`。
- Produces: `buildManifest(records)` 的技能字段 `exposureSessions`、`inCatalogTriggeredSessions`、`outsideCatalogLoads`、`unobservableCatalogLoads`。

- [ ] **Step 1: 写失败与未完成混合、目录外调用测试**

```js
test('失败率只使用已完成实例，目录外调用不进入目录触发分子', () => {
  const instances = [
    { skill: 'alpha', trigger: { kind: 'model' }, load: { ok: false }, catalog: { status: 'in-catalog' } },
    { skill: 'alpha', trigger: { kind: 'model' }, load: { ok: null }, catalog: { status: 'outside-catalog' } },
    { skill: 'alpha', trigger: { kind: 'user' }, load: { ok: true }, catalog: { status: 'outside-catalog' } },
  ]
  const counts = countInstances(instances)
  assert.deepEqual(counts, {
    loads: 2, userLoads: 1, completed: 2, pending: 1, failures: 1,
    duplicates: 0, outsideCatalogLoads: 2, unobservableCatalogLoads: 0,
  })
  assert.deepEqual(failureRate(instances), { numerator: 1, denominator: 2, value: 0.5 })
})
```

再构造一个用户 `/alpha` 在 seq 1、目录在 seq 2 的会话，断言 `buildManifest()` 中：

```js
assert.equal(row.exposureSessions, 1)
assert.equal(row.inCatalogTriggeredSessions, 0)
assert.equal(row.outsideCatalogLoads, 1)
```

- [ ] **Step 2: 运行测试并确认红**

Run: `node --test tests/unit-metrics.test.mjs tests/unit-parse.test.mjs`
Expected: FAIL，`countInstances` 或 `failureRate` 未定义，旧实现还会把目录外用户调用计入触发会话。

- [ ] **Step 3: 实现实例计数并接入 analyzeSession**

把 `excerpt()` 移到 `text.js`，让 `parse.js` 与 `instances.js` 都从 `text.js` 导入，禁止两个模块互相导入。把 `buildInstances()`、`blankRanges()`、`buildTimeline()` 移到 `instances.js`，并在 `make()` 返回对象中加入：

```js
catalog: catalogAt(catalogs, compactions, trigger.seq, trigger.name),
```

在 `instances.js` 增加：

```js
import { ratio } from './summarize.js'

export function countInstances(instances = []) {
  return {
    loads: instances.filter(row => row.trigger?.kind !== 'user').length,
    userLoads: instances.filter(row => row.trigger?.kind === 'user').length,
    completed: instances.filter(row => typeof row.load?.ok === 'boolean').length,
    pending: instances.filter(row => row.load?.ok == null).length,
    failures: instances.filter(row => row.load?.ok === false).length,
    duplicates: instances.filter(row => row.repeat === true).length,
    outsideCatalogLoads: instances.filter(row => row.catalog?.status === 'outside-catalog').length,
    unobservableCatalogLoads: instances.filter(row => row.catalog?.status === 'unobservable').length,
  }
}

export function failureRate(instances) {
  const counts = countInstances(instances)
  return ratio(counts.failures, counts.completed)
}
```

`analyzeSession()` 使用 `republishCount(catalogs)` 与 `countInstances(instances)`，删除手写的 `update` 重发计数和分散的失败计数。`sessionRow()` 改读新的 `counts.loads`，不再读 `counts.modelLoads`。`buildManifest()` 输出 `exposureSessions` 与 `inCatalogTriggeredSessions`，只在 `instance.catalog.status === 'in-catalog'` 时向后者添加会话；所有调用仍保留在实例列表中。

- [ ] **Step 4: 运行解析、指标和语料测试**

Run: `node --test tests/unit-catalog.test.mjs tests/unit-parse.test.mjs tests/unit-metrics.test.mjs tests/e2e-corpus.test.mjs`
Expected: 全部 PASS；语料中同哈希重发应为 0，不同哈希变化数与手写预期一致。

- [ ] **Step 5: 提交**

```bash
git add src/lib/instances.js src/lib/text.js src/lib/parse.js src/lib/metrics.js tests/unit-parse.test.mjs tests/unit-metrics.test.mjs tests/e2e-corpus.test.mjs
git commit -m "fix: unify invocation and failure metrics"
```

---

### Task 3: 采集覆盖与注册表时刻

**Files:**
- Create: `src/lib/record.js`
- Modify: `src/lib/capture.js`
- Modify: `src/lib/registry.js`
- Modify: `src/lib/config.js`
- Modify: `src/index.js`
- Modify: `tests/unit-capture.test.mjs`
- Modify: `tests/unit-registry.test.mjs`
- Modify: `tests/unit-metrics.test.mjs`

**Interfaces:**
- Produces: `captureCoverage(rows) -> {fromSeq,toSeq,since}|null`。
- Produces: `coverageForInstance(coverage, instance) -> 'captured' | 'not-captured' | 'unavailable'`。
- Produces: `createRegistryTracker({skillsService,logger})`，含 `refresh(cwd)`、`get(cwd)`。
- Consumes: capture 的 `registryProvider(cwd)`。

- [ ] **Step 1: 写部分覆盖和注册表身份测试**

```js
test('会话中途采集不会把早期实例标为已采集', () => {
  const coverage = captureCoverage([{ seq: 10, time: 100 }, { seq: 20, time: 200 }])
  assert.deepEqual(coverage, { fromSeq: 10, toSeq: 20, since: 100 })
  assert.equal(coverageForInstance(coverage, instanceFromTo(1, 5)), 'not-captured')
  assert.equal(coverageForInstance(coverage, instanceFromTo(10, 20)), 'captured')
  assert.equal(coverageForInstance(coverage, instanceFromTo(15, 25)), 'unavailable')
})

test('注册表来源和路径变化会改变身份指纹', () => {
  const before = [normalizeSkillRow({ name: 'a', description: 'A', source: 'user-dsh', path: '/old/SKILL.md' })]
  const after = [normalizeSkillRow({ name: 'a', description: 'A', source: 'project-dsh', path: '/new/SKILL.md' })]
  assert.notEqual(registryDigest(before), registryDigest(after))
})
```

`instanceFromTo()` 在测试文件中定义为：

```js
const instanceFromTo = (fromSeq, toSeq) => ({
  trigger: { seq: fromSeq },
  impact: { window: { fromSeq, toSeq } },
})
```

- [ ] **Step 2: 运行测试并确认红**

Run: `node --test tests/unit-capture.test.mjs tests/unit-registry.test.mjs`
Expected: FAIL，`captureCoverage` / `coverageForInstance` 不存在，旧注册表哈希相等。

- [ ] **Step 3: 实现覆盖区间与按 cwd 注册表**

在 `record.js` 实现：

```js
export function captureCoverage(rows = []) {
  const seqs = rows.map(row => row.seq).filter(Number.isFinite)
  if (seqs.length === 0) return null
  const times = rows.map(row => row.time).filter(Number.isFinite)
  return {
    fromSeq: Math.min(...seqs),
    toSeq: Math.max(...seqs),
    since: times.length > 0 ? Math.min(...times) : null,
  }
}

export function coverageForInstance(coverage, instance) {
  if (!coverage) return 'not-captured'
  const from = instance.trigger?.seq
  const to = instance.impact?.window?.toSeq ?? instance.load?.resultSeq ?? from
  if (!Number.isFinite(from) || from < coverage.fromSeq) return 'not-captured'
  if (!Number.isFinite(to) || to > coverage.toSeq) return 'unavailable'
  return 'captured'
}
```

把 `slimRecord()`、`mergeCapture()` 移入 `record.js`；记录写入 `capture: {coverage}`，删除会话级 `captured` 布尔值。全局 `captureSince` 取各覆盖区间 `since` 的最小非 null 值。

在 `registry.js` 使用递归排序对象键的 `stableStringify()` 后计算 `registryDigest()`，并增加：

```js
export function createRegistryTracker({ skillsService, logger }) {
  const snapshots = new Map()
  return {
    async refresh(cwd = '') {
      const key = cwd || ''
      const value = await snapshotRegistry(skillsService, { cwd: key, logger })
      if (value.rows.length > 0 || value.complete === true || !snapshots.has(key)) snapshots.set(key, value)
      return snapshots.get(key)
    },
    get(cwd = '') {
      return snapshots.get(cwd || '') ?? null
    },
  }
}
```

`capture.record()` 用 `session.cwd ?? session.header?.cwd ?? ''` 调用 `registryProvider(cwd)`。`index.js` 在启动、`session/created`、`skills/change` 时只刷新对应 cwd 的快照，不再因晚到注册表重建历史索引。删除 `captureRegistry` 配置和目录创建。提交前从本次全部 `records` 的 `capture.coverage.since` 计算全局最小值，使未变化会话也参与 `captureSince`。

- [ ] **Step 4: 运行采集、注册表和宿主接线测试**

Run: `node --test tests/unit-capture.test.mjs tests/unit-registry.test.mjs tests/unit-metrics.test.mjs tests/smoke-host.test.mjs`
Expected: 全部 PASS；历史实例没有采集来源时只能使用路径推定或缺失，不出现当前注册表直接事实。

- [ ] **Step 5: 提交**

```bash
git add src/lib/record.js src/lib/capture.js src/lib/registry.js src/lib/config.js src/index.js tests/unit-capture.test.mjs tests/unit-registry.test.mjs tests/unit-metrics.test.mjs tests/smoke-host.test.mjs
git commit -m "fix: scope capture and registry evidence by time"
```

---

### Task 4: 索引原子提交与内存查询

**Files:**
- Modify: `src/lib/indexer.js`
- Modify: `src/lib/config.js`
- Modify: `tests/smoke-host.test.mjs`
- Modify: `tests/unit-api.test.mjs`

**Interfaces:**
- Consumes: `record.js` 的 `slimRecord()`、`mergeCapture()`。
- Produces: `indexer.getSession(id)` 只读内存规范记录；`indexer.getManifest()` 与记录集来自同一次提交。
- Produces: `SCHEMA_VERSION = 3`。

- [ ] **Step 1: 写取消任务不发布部分索引的测试**

```js
test('取消 full refresh 不覆盖上一份完整 manifest', async () => {
  const first = indexer.refresh('full')
  await indexer.waitForIdle()
  const before = structuredClone(indexer.getManifest())
  assert.equal(first.state, 'done')

  const second = indexer.refresh('full')
  indexer.cancel()
  await indexer.waitForIdle()

  assert.equal(second.state, 'cancelled')
  assert.deepEqual(indexer.getManifest(), before)
})
```

另加 schema 测试：写入 `schemaVersion:2` 的 meta/manifest 后调用 `load()`，断言 `isReady() === false`，下一次刷新重建为 3。

- [ ] **Step 2: 运行测试并确认红**

Run: `node --test tests/smoke-host.test.mjs`
Expected: FAIL，旧实现取消后仍写部分 manifest，schema 仍为 2。

- [ ] **Step 3: 实现单一提交点和内存记录集**

在 `createIndexer()` 中用 `recordsById = new Map()` 替代 32 项 LRU。`load()` 读取 manifest 后把其会话文件加载到该 Map。`runJob()` 只有以下提交顺序：

```js
if (cancelRequested) {
  job.state = 'cancelled'
  job.finishedAt = now()
  job.current = null
  return job
}

await writeJsonAtomic(layout.manifest, built)
await writeJsonAtomic(layout.meta, nextMeta)
meta = nextMeta
manifest = built
recordsById = new Map(records.map(record => [record.session.id, record]))
ready = true
job.state = 'done'
```

`getSession(id)` 改为：

```js
function getSession(id) {
  return recordsById.get(id) ?? null
}
```

把 `SCHEMA_VERSION` 改为 3。旧 schema 的 meta/manifest 在 `load()` 中视为不可读，下一次刷新因没有 prior 而全量重建。不要删除原始 capture 文件。

- [ ] **Step 4: 运行索引与 API 测试**

Run: `node --test tests/smoke-host.test.mjs tests/unit-api.test.mjs tests/e2e-corpus.test.mjs`
Expected: 全部 PASS；取消后 manifest 深比较不变，重建后为 schema 3。

- [ ] **Step 5: 提交**

```bash
git add src/lib/indexer.js src/lib/config.js tests/smoke-host.test.mjs tests/unit-api.test.mjs
git commit -m "fix: commit complete indexes into memory"
```

---

### Task 5: 证据契约与唯一 API 指标层

**Files:**
- Create: `src/lib/evidence.js`
- Create: `src/lib/views.js`
- Modify: `src/lib/api.js`
- Modify: `src/lib/metrics.js`
- Modify: `src/lib/summarize.js`
- Modify: `tests/unit-api.test.mjs`
- Modify: `tests/unit-capture-notice.test.mjs`

**Interfaces:**
- Produces: `fact(source, at)`、`association(source)`、`inference(source)`、`estimate(source)`、`missing(reason)`。
- Produces: `buildOverview(records, query)`、`buildSkillProfile(records, name)`、`buildSessionView(record)`、`buildInstanceView(record, instanceId)`。
- Consumes: `countInstances()`、`failureRate()`、Task 1 目录关系和 Task 3 覆盖结果。

- [ ] **Step 1: 写跨接口口径与证据测试**

```js
test('overview 与 skills 使用相同失败率和目录触发率', async () => {
  const overview = await get('/overview')
  const skills = await get('/skills')
  const alpha = skills.json.rows.find(row => row.name === 'alpha')
  assert.deepEqual(overview.json.kpis.failureRate, { numerator: 1, denominator: 2, value: 0.5 })
  assert.deepEqual(alpha.failureRate, overview.json.kpis.failureRate)
  assert.equal(alpha.inCatalogTriggeredSessions, 1)
  assert.equal(alpha.outsideCatalogLoads, 1)
})

test('部分采集的实例返回稳定缺失代码', () => {
  assert.deepEqual(missing('not-captured'), {
    kind: 'missing', source: null, reason: 'not-captured', at: null,
  })
})
```

再为 `/export?session=不在manifest中的id` 断言 404，防止绕过 `maxSessions` 范围。

- [ ] **Step 2: 运行测试并确认红**

Run: `node --test tests/unit-api.test.mjs tests/unit-capture-notice.test.mjs`
Expected: FAIL，旧接口使用中文 `tier`、不同分母，并可能导出不在 manifest 的旧文件。

- [ ] **Step 3: 实现证据构造与响应视图**

`evidence.js`：

```js
const make = (kind, source = null, reason = null, at = null) => ({ kind, source, reason, at })
export const fact = (source, at = null) => make('fact', source, null, at)
export const association = (source = 'log') => make('association', source)
export const inference = (source = 'path') => make('inference', source)
export const estimate = (source = 'log') => make('estimate', source)
export const missing = reason => make('missing', null, reason)
```

把 API 的业务视图移入 `views.js`。总览先按 query 选择 session id，再把这些 id 对应的规范记录交给 `metrics.js`；`/skills` 和 `/skill` 使用同一个聚合函数，不保留 `aggregateSkills()` 的第二套公式。

实例文件字段按 `coverageForInstance()` 返回证据：

```js
const coverage = coverageForInstance(record.capture?.coverage, instance)
const filesEvidence = coverage === 'captured'
  ? fact('capture')
  : missing(coverage === 'not-captured' ? 'not-captured' : 'unavailable')
```

只有覆盖完整且文件列表为空时，文本才是“窗口内没有记录到文件改动”。来源采集行使用 `fact('capture')`，路径推导使用 `inference('path')`，当前注册表不得出现在历史实例来源中。

从 `api.js` 删除 `/ai/summarize`；`requireReady()` 同时返回 manifest 和对应记录集。详情与导出先检查 id 是否在当前 manifest 中。

- [ ] **Step 4: 运行 API、证据和鉴权测试**

Run: `node --test tests/unit-api.test.mjs tests/unit-auth.test.mjs tests/unit-capture-notice.test.mjs tests/smoke-host.test.mjs`
Expected: 全部 PASS；坏 Origin、跨站、无 Origin、token 缺失/正确四类结果保持原契约。

- [ ] **Step 5: 提交**

```bash
git add src/lib/evidence.js src/lib/views.js src/lib/api.js src/lib/metrics.js src/lib/summarize.js tests/unit-api.test.mjs tests/unit-auth.test.mjs tests/unit-capture-notice.test.mjs tests/smoke-host.test.mjs
git commit -m "refactor: serve facts through one metrics contract"
```

---

### Task 6: 克制客户端与语义样式

**Files:**
- Modify: `src/client.js`
- Modify: `tests/client-mount.test.mjs`
- Modify: `tests/smoke-host.test.mjs`

**Interfaces:**
- Consumes: `evidence {kind,source,reason,at}`、实例 `catalog.status`、来源集合。
- Produces: `.dsi-view--overview|skills|skill|sessions|session|instance`。

- [ ] **Step 1: 写客户端收敛测试**

```js
const clientSource = fs.readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')

test('客户端不含 AI 或任务分类，并使用语义视图类', () => {
  assert.equal(clientSource.includes('/ai/summarize'), false)
  assert.equal(clientSource.includes('taskTypes'), false)
  assert.equal(clientSource.includes('classify'), false)
  for (const name of ['overview', 'skills', 'skill', 'sessions', 'session', 'instance']) {
    assert.ok(clientSource.includes(`dsi-view--${name}`))
  }
})

test('证据样式只依赖稳定代码', () => {
  assert.equal(CSS.includes('[data-tier="推定"]'), false)
  assert.ok(CSS.includes('[data-kind="inference"]'))
  assert.ok(CSS.includes('[data-reason="unobservable"]'))
})
```

- [ ] **Step 2: 运行客户端测试并确认红**

Run: `node --test tests/client-mount.test.mjs`
Expected: FAIL，当前仍有 AI 设置、分类卡片、中文 tier 和结构选择器。

- [ ] **Step 3: 修改视图与证据组件**

六个视图根节点分别使用：

```js
h('div', { className: 'dsi-view dsi-view--overview' }, ...)
h('div', { className: 'dsi-view dsi-view--skills' }, ...)
h('div', { className: 'dsi-view dsi-view--skill' }, ...)
h('div', { className: 'dsi-view dsi-view--sessions' }, ...)
h('div', { className: 'dsi-view dsi-view--session' }, ...)
h('div', { className: 'dsi-view dsi-view--instance' }, ...)
```

用以下映射替换页面结构选择器，保留原有声明块：

```text
.dsi-view:has(> .dsi-more)                         → .dsi-view--overview
.dsi-view:has(> .dsi-toolbar > select)             → .dsi-view--skills
.dsi-view:has(> h2)                                → .dsi-view--instance
.dsi-view:has(> .dsi-head):not(:has(> .dsi-timeline)) → .dsi-view--skill
.dsi-view:has(> .dsi-timeline)                     → .dsi-view--session
.dsi-view:has(> .dsi-toolbar):not(:has(> .dsi-toolbar > select)) → .dsi-view--sessions
```

新增证据组件：

```js
function Evidence(props) {
  const value = props.value
  return h('span', {
    className: 'dsi-tier',
    'data-kind': value.kind,
    'data-reason': value.reason || undefined,
  }, evidenceText(value))
}
```

`evidenceText()` 只根据 `kind/reason` 取 DICT 文案：fact=直接记录/Fact，association=关联行为/Associated，inference=推定/Inferred，estimate=估算/Estimated，not-captured=当时未安装插件/Not captured，unobservable=不可观察/Unobservable，unavailable=不可获得/Unavailable。

删除 AI 设置、任务分类卡片与列；在实例和技能行中展示 `catalog.status` 对应的目录内、目录外、不可观察状态。来源集合逐项显示，不使用单一来源覆盖历史。

- [ ] **Step 4: 运行客户端与真实数据快照测试**

Run: `node --test tests/client-mount.test.mjs tests/smoke-host.test.mjs`
Expected: 全部 PASS；六条深链仍渲染，现有 palette 对比度、无持续动画和隐私断言不变。

- [ ] **Step 5: 提交**

```bash
git add src/client.js tests/client-mount.test.mjs tests/smoke-host.test.mjs
git commit -m "refactor: keep client focused on observed facts"
```

---

### Task 7: 删除空功能与双版本包袱

**Files:**
- Delete: `src/lib/ai.js`、`src/lib/classify.js`
- Delete: `legacy/`、`install/`、`tools/`
- Delete: `tests/unit-install.test.mjs`、`tests/unit-semver.test.mjs`、`tests/guard-legacy.test.mjs`、`tests/unit-classify.test.mjs`
- Delete: `docs/version-distribution.md`、`docs/upgrade-dsh-0.2.1-to-0.2.2.md`
- Modify: `package.json`、`src/lib/config.js`、`tests/unit-config.test.mjs`
- Modify: `README.md`、`README_en.md`、`docs/architecture.md`、`docs/compatibility.md`、`docs/privacy-and-auth.md`
- Modify: `AGENTS.md`、`CHANGELOG.md`、`NOTES.md`

**Interfaces:**
- Produces: 单一代码库、插件 0.3.0、schema 3、`engines.dsh >=0.2.1-rc.2 <0.3.0`。
- Consumes: 前六个任务已验证的事实与证据行为。

- [ ] **Step 1: 写配置与仓库形状断言**

```js
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('0.3.0 只保留观察器配置和单宿主范围', () => {
  const config = normalizeConfig({}, { env: {}, home: '/home/example', cwd: '/work' })
  assert.equal(SCHEMA_VERSION, 3)
  assert.equal('ai' in config, false)
  assert.equal('captureRegistry' in layout(config.dataDir), false)
  assert.equal(pkg.version, '0.3.0')
  assert.equal(pkg.engines.dsh, '>=0.2.1-rc.2 <0.3.0')
  assert.equal(pkg.scripts['legacy:sync'], undefined)
  assert.equal(pkg.scripts['dist:build'], undefined)
})
```

- [ ] **Step 2: 运行配置测试并确认红**

Run: `node --test tests/unit-config.test.mjs tests/guard-whitelist.test.mjs`
Expected: FAIL，当前仍有 AI、legacy/installer 和旧版本范围。

- [ ] **Step 3: 删除并同步配置文档**

```bash
git rm -r legacy install tools
git rm src/lib/ai.js src/lib/classify.js
git rm tests/unit-install.test.mjs tests/unit-semver.test.mjs tests/guard-legacy.test.mjs tests/unit-classify.test.mjs
git rm docs/version-distribution.md docs/upgrade-dsh-0.2.1-to-0.2.2.md
```

`package.json` 保留 `name/private/type/main/exports/files/dsh` 和两条测试脚本，版本与 engines 改为：

```json
{
  "version": "0.3.0",
  "engines": {
    "node": ">=24.9",
    "dsh": ">=0.2.1-rc.2 <0.3.0"
  }
}
```

删除 `legacy:sync`、`dist:build`。`src/lib/config.js` 的 `PLUGIN_VERSION` 改为 `0.3.0`。配置删除 `ai`、`cacheAi`、`captureRegistry`，保留 `capture.enabled`、`index.autoRefresh`、`index.maxSessions=5000` 和 HTTP 运维配置。

文档必须明确：只做观察、schema 3 自动重建、capture 数据目录、单写者、5000 默认上限、两份原规格是历史文档、安装仅 link/npm pack、当前注册表不回填历史。CHANGELOG 列出 `/ai/summarize`、分类字段、中文 tier、legacy/installer 的删除。NOTES 只写当前目标、当前增量、下一步、最后决定和验证结果，不保留已完成的旧 PR 待办。

- [ ] **Step 4: 运行全量测试**

Run: `npm run test:ci`
Expected: `fail 0`；不再有 legacy/installer 测试，鉴权、隐私、语料、客户端和宿主测试仍执行。

- [ ] **Step 5: 提交**

```bash
git add package.json src/lib/config.js tests/unit-config.test.mjs README.md README_en.md docs/architecture.md docs/compatibility.md docs/privacy-and-auth.md AGENTS.md CHANGELOG.md NOTES.md tests/guard-whitelist.test.mjs
git commit -m "refactor!: remove speculative features and legacy distribution"
```

---

### Task 8: 真实宿主验收、issue 与 PR

**Files:**
- Create locally only: `.tmp/observer-issue.md`、`.tmp/observer-pr.md`
- Modify if verification exposes a defect: only the implicated source and test files

**Interfaces:**
- Consumes: 完整 `fix/observer-facts` 分支和同一 `npm pack` 产物。
- Produces: 一个 issue、一个指向 `main` 的 PR；缺少真实宿主证据时为 Draft。

- [ ] **Step 1: 检查工作树、测试和隐私**

```bash
git status --short
git diff --check origin/main...HEAD
npm run test:ci 2>&1 | tee .tmp/observer-test.log
PII="$(printf '\x78\x75\x73\x68\x65')|session-[0-9a-f]{8}|$(printf '\x44\x58\x77\x6f\x72\x6b')"
git grep -nE "$PII" -- . ':!tests/fixtures/scan-frozen.json'
```

Expected: 测试 `fail 0`，`git diff --check` 无输出，PII 检索无输出；`docs/design/` 若仍为原有未跟踪目录，不加入提交。

- [ ] **Step 2: 构建唯一产物并准备真实宿主输入**

```bash
mkdir -p .tmp/observer-pack
npm pack --pack-destination .tmp/observer-pack --json
node -e 'const fs=require("node:fs"),c=require("node:crypto");console.log(c.createHash("sha256").update(fs.readFileSync(".tmp/observer-pack/dsh-skill-review-0.3.0.tgz")).digest("hex"))'
```

真实宿主验收需要维护者提供以下环境输入；它们不是可猜测的仓库常量：

```bash
: "${DSH_021_CLI:?需要 0.2.1 lib/bin.js 路径}"
: "${DSH_022_CLI:?需要 0.2.2 lib/bin.js 路径}"
: "${DSH_021_ORIGIN:?需要已启动的 0.2.1 临时宿主 origin}"
: "${DSH_022_ORIGIN:?需要已启动的 0.2.2 临时宿主 origin}"
node "$DSH_021_CLI" --version
node "$DSH_022_CLI" --version
```

Expected: 两个版本分别位于 0.2.1、0.2.2；两个 origin 都使用临时 `DSH_HOME`，不是维护者 live profile。若任一输入不存在，跳到 Step 4 创建 Draft PR，并在正文明确缺少真实宿主验证；不得写“已验证”。

- [ ] **Step 3: 对两个真实宿主执行同一组 API 验收**

```bash
INDEX=0
for ORIGIN in "$DSH_021_ORIGIN" "$DSH_022_ORIGIN"; do
  INDEX=$((INDEX + 1))
  LOG=".tmp/observer-host-$INDEX.log"
  : > "$LOG"
  for ENDPOINT in status overview skills sessions; do
    curl -fsS -w '\nHTTP %{http_code}\n' "$ORIGIN/api/dsh-skill-review/$ENDPOINT" | tee -a "$LOG"
  done

  SESSION_ID=$(curl -fsS "$ORIGIN/api/dsh-skill-review/sessions" | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const rows=JSON.parse(s).rows;if(!rows.length)process.exit(2);process.stdout.write(rows[0].id)})')
  SESSION_JSON=$(curl -fsS --get --data-urlencode "id=$SESSION_ID" "$ORIGIN/api/dsh-skill-review/session")
  INSTANCE_ID=$(printf '%s' "$SESSION_JSON" | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const rows=JSON.parse(s).record.instances;if(!rows.length)process.exit(2);process.stdout.write(rows[0].id)})')
  printf '%s\n' "$SESSION_JSON" | tee -a "$LOG"
  curl -fsS -w '\nHTTP %{http_code}\n' --get --data-urlencode "session=$SESSION_ID" --data-urlencode "id=$INSTANCE_ID" "$ORIGIN/api/dsh-skill-review/instance" | tee -a "$LOG"
  curl -fsS -w '\nHTTP %{http_code}\n' --get --data-urlencode "session=$SESSION_ID" "$ORIGIN/api/dsh-skill-review/export" | tee -a "$LOG"
done
```

Expected: 两端点宿主均返回 schema 3；目录外调用保持 `outside-catalog`，未完成不进入失败率分母，实例证据为英文代码，详情和导出 200。浏览器按 overview → skill → session → instance 打开同一证据链。保存原始状态码和版本输出供 PR 使用。

- [ ] **Step 4: 创建 issue 和 PR，不合并**

`.tmp/observer-issue.md` 正文使用：

```markdown
## 问题
当前观察器把会话级并集当成调用时事实，且包含未接通 AI、推定分类和双版本分发包袱。

## 目标
只保留本地事实观察；修复目录时刻、采集覆盖、指标、证据契约和单代码库分发，不做技能优化或建议。

## 验收
- 目录外调用、republish、失败率、部分采集均有回归测试。
- schema 3 自动重建，取消索引不发布部分结果。
- test:ci 全绿，隐私与鉴权守卫通过。
- 真实 0.2.1/0.2.2 验证同一产物；缺失时 PR 保持 Draft。
```

创建 issue、推送并创建 PR：

```bash
ISSUE_URL=$(gh issue create --title "fix: 收敛为克制观察器并修复事实语义" --body-file .tmp/observer-issue.md)
ISSUE_NUMBER=${ISSUE_URL##*/}
git push -u origin fix/observer-facts
```

用实际 issue 号和原始日志生成四段 PR 正文：

```bash
{
  cat <<EOF
## 改了什么
按 seq 重放目录与采集覆盖，统一指标和证据代码；删除 AI、分类和双版本分发；schema 升为 3。

## 对应需求
Closes #${ISSUE_NUMBER}

## 证据
EOF
  cat .tmp/observer-test.log
  shopt -s nullglob
  HOST_LOGS=(.tmp/observer-host-*.log)
  if ((${#HOST_LOGS[@]} == 0)); then
    echo '真实 0.2.1/0.2.2 宿主验证未执行，因此本 PR 保持 Draft。'
  else
    for LOG in "${HOST_LOGS[@]}"; do cat "$LOG"; done
  fi
  cat <<'EOF'

## 回滚
恢复 0.2.2 插件产物，删除派生 manifest/meta 后由旧版重建；保留原始 capture 和会话日志。远端不合并在本任务执行。
EOF
} > .tmp/observer-pr.md
```

有真实宿主证据时：

```bash
gh pr create --base main --head fix/observer-facts \
  --title "fix!: 收敛为克制观察器并修复事实语义" \
  --body-file .tmp/observer-pr.md
```

缺少真实宿主证据时：

```bash
gh pr create --draft --base main --head fix/observer-facts \
  --title "fix!: 收敛为克制观察器并修复事实语义" \
  --body-file .tmp/observer-pr.md
```

Expected: 输出 issue 与 PR URL；不要执行 `gh pr merge`。

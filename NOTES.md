# NOTES
状态：0.3.0 已合并；PR #15（userLoads 单口径 + AGENTS.md）与 PR #16（第 2–5 步清理，base #15）均 CI 4/4 pass、待合并；测试 131/131
目标：把插件收敛成只观察本地会话事实的观察器——按 seq 重放目录、按覆盖区间给采集证据、指标只算一层、证据用稳定代码、删掉未接通的 AI 与双版本分发包袱
本轮增量（2026-11-25）：Task 1–7 全部提交，测试 130/130 全绿（含评审修复后的两条 API 回归）；issue #12 与 PR #13 已合并
- Task 1 `1c93ecc`：`src/lib/catalog.js` 按 seq 重放目录，`catalogAt()` 给出 in-catalog / outside-catalog / unobservable；`republishCount()` 改按相邻哈希。
- Task 2 `4df533e`：`src/lib/text.js`（文本辅助）、`src/lib/instances.js`（实例与计数），`modelLoads` 全仓改名 `loads`，失败率分母只算已完成实例。
- Task 3 `9ad6085`：`src/lib/record.js` 采集覆盖 + 记录瘦身；注册表按 cwd 分存（`createRegistryTracker`），晚到快照不再重建历史索引。
- Task 4 `6a30d95`：索引去掉 LRU 缓存改内存 Map；任务收尾唯一提交点，取消的 full refresh 不覆盖上一份清单；`SCHEMA_VERSION=3`。
- Task 5 `f57b1e0`：`src/lib/evidence.js` 稳定证据代码、`src/lib/views.js` 六视图响应；`metrics.skillAggregates()` 成为唯一指标层；删除 `POST /ai/summarize`。
- Task 6 `90b23ef`：客户端六视图改语义类 `.dsi-view--*`、`Evidence` 组件按 `data-kind`/`data-reason`、删 AI 设置与任务分类卡片列、目录状态逐条显示。
- Task 7 `ff5ff6f`：删 `src/lib/ai.js`、`src/lib/classify.js`、`legacy/`、`install/`、`tools/` 与 4 个配套测试、2 份文档；`package.json` 0.3.0、`engines.dsh = ">=0.2.1-rc.2 <0.3.0"`；白名单守卫的 ALLOWED_DIRS 收敛到 `src/ tests/ docs/ .github/ .tmp/`。
- 验证（Task 8）：`npm run test:ci` 130/130；同一份 `npm pack` 产物（`dsh-skill-review-0.3.0.tgz`，88781 字节，sha256 `7dbd5b4f768ff98971f67001b9a5fddc765c9db6b3bf7f64c4a3c81a078d1015`）分别装进真实 0.2.1-rc.5 与 0.2.2-rc.3 宿主（各自独立临时 DSH_HOME）：`/status`、`/overview`、`/skills`、`/sessions`、`/session`、`/instance`、`/export` 全 200，schemaVersion=3；`gamma` 在目录外调用记为 `outsideCatalogLoads: 1`，实例目录状态 `in-catalog` / `outside-catalog` 分明；目录外调用读不到文件清单时证据码是 `missing:not-captured`（不是「没有变化」）；`POST /ai/summarize` 与越界 id 一律 404。
- 流程：issue #12（需求）与 PR #13（`fix/observer-facts` → `main`，`Closes #12`），CI 4/4 pass（ubuntu/windows × node 24）；PR 正文含原始测试汇总与两台真实宿主的状态码。已合并为 `8301cd6`（squash），issue 自动关闭，分支已删。
- 评审打回（2026-11-25）：两条阻断项——①`republish` 仍走「目录消息数 − 有目录的会话数」，与设计文档 `observer-facts-design.md:74` 的「相邻目录哈希变化」不符，且 `mergeCapture()` 会用「带 update 的采集行条数」覆盖 parse 按哈希算出的值；②中英文 README 与 `docs/explainer.html` 仍在描述已删功能（`0.2.0.tgz`、`ai.enabled`、任务类型/阶段、`index.maxSessions` 写「不限」）。
- 修复 `48b0dbe`：`record.js` 的 `mergeCapture()` 改用 `republishCount(record.catalogs)`；`metrics.js` 的 `sessionRow()` 拆出 `catalog.messages`（事件数）与 `catalog.revisions`（相邻哈希不同的版本数）并单独暴露 `republish`，`catalog.versions` 不再身兼两义；`views.js` 的 `kpis.republish` 改为对每会话求和、标签改为「相邻目录哈希变化次数」；`parse.js` 的 `schemaVersion` 直接返回 `SCHEMA_VERSION`。文档侧：两份 README 同步 0.3.0（版本号、删 `ai.enabled` 与任务类型/阶段、`index.maxSessions` 改 5000）；`docs/explainer.html` 整篇建立在已删功能上，选择标记为 0.1.0 历史版本加顶部横幅，两份 README 移除其入口；`docs/architecture.md` 不变量第 3 条补充两个字段不得兼任的口径。
- API 层回归（评审要求的核心验收）：`tests/unit-api.test.mjs` 新增两条走完整链路（parse → record → metrics → views）——同哈希重发断言 `kpis.republish === 0` 且 `catalogMessages === 2`、换内容后 `=== 1`；以及「有采集行时不被采集条数覆盖」。两条用例各自回退对应实现后都会失败（回退 `record.js` 第 2 条失败，回退 `views.js` 两条都失败），确认不是自证。
- 真实宿主复验（0.2.2-rc.3，新 tarball `89237` 字节 / sha256 `b8cdf5294678eddcfa0340186eda1e2810b4d5b3baaf5676b48d83fb06ac3144`）：同哈希会话 `messages:2 / revisions:1 / republish:0`，不同哈希会话 `messages:2 / revisions:2 / republish:1`，`/overview` 的 `kpis.republish === 1` 且等于各会话求和。宿主侧鉴权细节：`dsh plugin --profile web add` 才是正确语法（`--profile` 在子命令前），启动用 `dsh web --port N --no-open`；插件 API 需要宿主的签名 cookie（`/?token=…` 换 Set-Cookie），裸 `Authorization: Bearer` 会 401。
本轮增量（2026-12-02，接手审计七步）：
- PR #15 `fix/single-source-counts` → `main`（`7b098f8` + `b4e2b1c`）：`mergeCapture()` 为「只在采集里出现」的用户调用补最小实例，`record.counts` 一律由 `countInstances()` 重算；`userLoads` 不再有两个值。API 层回归「有采集行时 userLoads 只有一套口径」，回退实现即失败（1 vs 2）。`AGENTS.md` 恢复七条不变量等完整规则。
- PR #16 `refactor/single-source-names` → `fix/single-source-counts`（`715a7b9` 代码 + `8d365d1` 文档）：一概念一名（`catalogMessages`/`catalogRevisions` 拍平、`counts.catalogs` 改名、`counts2`→`instanceCounts`、`dsi-tier`→`dsi-evidence`）；拆出 `lib/http-errors.js`、`lib/time-bucket.js`；`sha256` 只留 `lib/text.js`；客户端删四个本地证据工厂，改由接口给 `captureEvidence`/`sourceEvidence`/`catalogEvidence`；删 `caps`、9 个死文案键；禁词表移到 `tests/helpers/copy-policy.mjs`；`SCHEMA_VERSION` 3→4（字段改名破坏缓存兼容）；新增 `docs/README.md` 索引，`docs/design/` 进 `.gitignore`。测试 131/131。
- 未做：第 7 步流程噪声归档（869 行计划压成决策记录、原文件移 `docs/archive/`、NOTES 只留三段、CHANGELOG 的 Unreleased 清视觉条目）。
- 偏差：`views.js` 537 行，未达审计给的 450 行目标；剩下的是六个 `build*` 大函数，属 P5，不在第 2–5 步范围。

下次：先合 #15 再合 #16（#16 的 base 会在 #15 合并后自动改指向 main）；然后做第 7 步归档。浏览器端六视图渲染仍未验证（需宿主登录态）；`kpis.catalogRevisions` 已在 API 暴露但总览页未渲染
技能：无
最后决定：只做观察，不做评分/建议/AB/模型总结/自动决策；证据是稳定代码不是中文措辞，中文只在客户端查表；旧 schema 不迁移，直接全量重建；双版本线（`legacy/` 冻结 + `install/` 分发）整体删除——维护两份代码同时正确的成本高于「旧宿主请先升级」的收益。PII 三段一律不写回文档或 PR 描述；字段改名必须同时升 `SCHEMA_VERSION`，不做兼容读法（旧清单全量重建比维护两套读法便宜）
更新日期：2026-12-02

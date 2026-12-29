# 技能分档与使用效率决策

日期：2026-12-30
状态：已通过 GPT 方案评审与实现验收，取代「只观察、不建议」的产品边界。

## 目标

插件要帮助用户提高技能使用效率：打开首屏就能看出哪些技能有使用证据、哪些需要修复、哪些值得精简排查、哪些证据不足。结论必须能从本机日志和当前注册表稳定复算，不打黑盒分、不调用模型生成运行时结论、不自动修改技能文件。

## 确定性分流

唯一实现是 `src/core/recommendations.ts` 的 `classifySkill()`。`MIN_EXPOSURE_SESSIONS_FOR_REVIEW = 5`，按以下优先级得到 `advice = { disposition, reason }`：

| 顺序 | disposition | 条件 | reason | 用户含义 |
| --- | --- | --- | --- | --- |
| 1 | `repair` | `failures > 0` | `loads-failed` | 先修复明确失败 |
| 2 | `review` | 模型与用户调用均为 0，且 `exposures >= 5` | `inactive-catalog` | 反复曝光但未使用，可排查精简 |
| 3 | `observe` | 零调用且 `0 < exposures < 5` | `insufficient-catalog` | 曝光证据不足 |
| 4 | `observe` | 有调用但 `completed = 0` | `loads-pending` | 只有未完成调用 |
| 5 | `unexposed` | 零调用且 `exposures = 0` | `no-catalog-exposure` | 没有目录曝光，不能据此判断不需要 |
| 6 | `keep` | 其余有已完成调用且无失败 | `completed-loads` | 有使用证据，不是永久保留承诺 |

`review` 是行动优先级，不是技能质量分。`keep`、`repair`、`review` 也不推断未来的任务价值。

## 目录成本

`catalogChars` 在 `skillAggregates()` 中累计：每条目录事件内，该技能 `name.length + description.length`。相同目录重复注入也累计，因为每次都占用目录条目字符。

该值不含目录框架，不换算 token，也不声称全部能够节省。总览的 `reviewCatalogChars` 只汇总 `review` 档，用于确定排查顺序。

## 当前注册表与历史日志

- `buildManifest()` 先纳入当前注册表，再合并历史目录与调用；注册表独有的技能进入 `unexposed`。
- 宿主索引使用各 cwd 当前快照的并集，`registered=true` 只表示技能出现在任一当前快照，不用于证明另一技能已经卸载。
- 首轮索引等待首个注册表快照；后续快照变化只需增量刷新清单，不重写历史实例。
- 注册表独有行的来源证据是 `fact('registry')`；当前注册表补充历史行来源时仍标推定。
- CLI 没有宿主注册表，只按日志分档。

## 产品与接口收敛

- `/overview` 返回 `summary / queues / rules`，首屏展示精简候选、失败修复、有使用证据和未曝光队列；删除周趋势、项目分布和旧遥测 KPI。
- `/skills` 以分档和行动优先级组织，支持 `disposition` 筛选与 `catalogChars` 排序。
- `/skill` 保留描述版本 Diff 与实例下钻，删除周趋势、共同加载和 token 均值模块；注册表独有技能也可打开详情。
- Cordis Service 以 `getReviewCandidates()` 取代 `getUntriggered()`；Agent 工具以 `review` 取代 `untriggered` action。
- JSON / Markdown / HTML 报告与 CLI 使用同一分档。`untriggered` 仅保留为诊断 Prompt 的兼容 kind，输入范围改为 `review` 档。
- 会话和单次调用下钻继续提供原始证据，本轮不重写 `moment` / `impact` 等日志解析结构。

`INDEX_SCHEMA_VERSION` 从 6 升为 7，旧派生索引全量重建。客户端只翻译稳定代码，不重新计算分档。

## 评审与验证

GPT-6-Luna 方案评审通过：总体通过概率 0.81；目标、证据、目录成本、注册表、范围、架构、验证专项分别为 0.95、0.81、0.98、0.95、0.92、0.82、0.86。

验收覆盖五档边界、失败优先、pending、0/1/4/5 曝光、重复目录事件成本、注册表并集、注册表独有详情、五会话零调用 API 队列、报告、CLI 和客户端渲染。交付执行 `npm run test:ci`、真实 CLI 合成语料验证、隐私检索和文档一致性检查。

实现验收结果：`npm run test:ci` 157/157，`pack:check` 通过（47 个文件、169.7 KB，安装 + CLI + 消费方类型冒烟）。GPT-6-Luna 总体验收通过概率 0.97；目标、正确性、一致性、注册表时序、清理文档、验证专项分别为 0.95、0.92、0.94、0.89、0.91、0.91。

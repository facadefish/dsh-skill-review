# 文档索引

`docs/` 下只有三类东西：**现行**（跟着代码走）、**冻结**（改代码不回头改它）、
**历史**（只作对照，不再是入口）。找不到用途的文件说明它该被删掉或归档。

| 路径 | 类别 | 一句话 |
| --- | --- | --- |
| [architecture.md](architecture.md) | 现行 | 数据怎么流、模块边界、七条不变量、命名表 |
| [compatibility.md](compatibility.md) | 现行 | 宿主版本范围、索引 schema、升级与发布清单 |
| [privacy-and-auth.md](privacy-and-auth.md) | 现行 | 本地鉴权四类场景、提交前的脱敏检索 |
| [decisions/2026-11-25-observer-facts.md](decisions/2026-11-25-observer-facts.md) | 现行 | 0.3.0 的决策记录：为什么这样做、否决了什么 |
| [specs/2026-11-12-dsh-skill-review-design.md](specs/2026-11-12-dsh-skill-review-design.md) | 冻结 | 产品设计原稿；哈希记在 `tests/fixtures/frozen-baseline.json` |
| [specs/2026-11-12-dsh-skill-review-implementation.md](specs/2026-11-12-dsh-skill-review-implementation.md) | 冻结 | 施工稿；哈希同上 |
| [specs/2026-11-20-visual-redesign-pinboard-chronicle-v8.md](specs/2026-11-20-visual-redesign-pinboard-chronicle-v8.md) | 现行 | 方案八视觉改造的实施记录与六视图截图说明 |
| [specs/assets/](specs/assets/) | 现行 | 上面那份视觉记录的截图（WebP） |
| [images/](images/) | 现行 | README 首屏与下钻视图截图（取自上面视觉基线，深色） |
| [social/](social/) | 现行 | 社交预览图 1280×640；GitHub 只能手动上传，无 API |
| [superpowers/specs/2026-11-25-observer-facts-design.md](superpowers/specs/2026-11-25-observer-facts-design.md) | 现行 | 0.3.0「克制观察器」的设计依据 |
| [archive/2026-11-25-observer-facts-plan.md](archive/2026-11-25-observer-facts-plan.md) | 历史 | 已执行完毕的 0.3.0 施工计划，只作追溯；决策看 `decisions/` |
| [storefront/baseline-2026-12-14.json](storefront/baseline-2026-12-14.json) | 历史 | 门面审计基线（92.5/100）；四周后复测只对比 `total` 与 `metrics` |
| [explainer.html](explainer.html) | 历史 | 0.1.0 的图文说明书，页首有横幅说明它已过时 |
| `design/` | 本地原型 | 早期界面原型（未跟踪、已 gitignore），**不参与运行**，不随仓库发布 |

现行文档改了就跟着代码一起改；冻结文档只有在明确要求时才动，动完要重算
`tests/fixtures/frozen-baseline.json` 的哈希。

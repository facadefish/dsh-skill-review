# 文档索引

`docs/` 分为**现行**（跟着代码走）、**冻结**（历史基线，不随代码改写）和**历史**（只作追溯）。

| 路径 | 类别 | 用途 |
| --- | --- | --- |
| [architecture.md](architecture.md) | 现行 | 数据流、模块边界、分档契约与不变量 |
| [compatibility.md](compatibility.md) | 现行 | 宿主版本、索引 schema、升级与发布 |
| [privacy-and-auth.md](privacy-and-auth.md) | 现行 | 采集范围、鉴权矩阵与脱敏检查 |
| [decisions/2026-12-30-skill-disposition.md](decisions/2026-12-30-skill-disposition.md) | 现行 | 技能五档、目录成本、注册表合并与 GPT 评审记录 |
| [decisions/2026-11-25-observer-facts.md](decisions/2026-11-25-observer-facts.md) | 历史 | 0.3.0 事实语义决策；D1 已由新分档决策取代，其余用于追溯 |
| [specs/](specs/) | 冻结 | 原始产品、实施与视觉规格；哈希由 `tests/fixtures/frozen-baseline.json` 守卫 |
| [specs/assets/](specs/assets/) | 冻结 | 视觉规格的原始截图，不代表当前界面 |
| [superpowers/specs/2026-11-25-observer-facts-design.md](superpowers/specs/2026-11-25-observer-facts-design.md) | 历史 | 0.3.0「只观察」设计依据，产品边界已更新 |
| [archive/2026-11-25-observer-facts-plan.md](archive/2026-11-25-observer-facts-plan.md) | 历史 | 已完成的 0.3.0 施工计划 |
| [storefront/baseline-2026-12-14.json](storefront/baseline-2026-12-14.json) | 历史 | 门面审计基线 |
| [explainer.html](explainer.html) | 历史 | 0.1.0 图文说明书，页首有过时标记 |
| [social/](social/) | 现行 | 社交预览图 |
| `design/` | 本地原型 | 未跟踪、已 gitignore，不参与运行或发布 |

现行文档与代码同改。冻结规格不改；确需变更时必须重算冻结哈希并说明理由。当前界面与分档以 README、架构文档和 2026-12-30 决策为准，历史截图与规格不作为验收依据。

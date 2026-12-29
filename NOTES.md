# NOTES

状态（2026-12-30）：`refactor/skill-disposition` 已完成技能使用效率重构，基线为 `origin/main` 的 `6189d01`。插件版本仍为 `1.1.0`，`INDEX_SCHEMA_VERSION = 7`。核心五档由 `src/core/recommendations.ts` 定义，当前注册表与历史日志在 `src/core/metrics.ts` 合并；总览、列表、详情、报告、CLI、Cordis Service 和 Agent 工具共用同一结论。

验证：`npm run test:ci` 157/157，`pack:check` 通过（47 个文件、169.7 KB）。GPT-6-Luna 方案评审通过（总体 0.81），实现验收通过（总体 0.97）。评审与规则见 `docs/decisions/2026-12-30-skill-disposition.md`。

下一步：如需发布，按 `REVIEW.md` 在独立评审站复核后走 PR；旧派生索引会按 schema 7 自动重建，原始日志不变。

最后决定：`review` 是至少 5 个曝光会话且零调用的精简排查候选，`keep` 只表示有使用证据，`unexposed` 不表示不需要；目录成本只报名称与描述累计字符，不冒充 token 或确定节省量。历史规格与视觉资产保持冻结，README 旧截图的重复副本已清理。

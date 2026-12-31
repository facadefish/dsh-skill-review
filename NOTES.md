# NOTES

状态（2026-12-31）：版本 `1.2.0`，适配 DSH `0.4.0-rc.2`（`engines.dsh` 与 4 个 `@deepseek-ai/dsh-*` peers 扩为 `>=0.2.2-rc.1 <0.5.0-0`，`compat.ts` 新增 `0.4` 版本线，点号服务键依赖 0.4 P19 归一化并保持 0.3/0.2.2 兼容）。`refactor/skill-disposition` 已完成技能使用效率重构（基线 `origin/main` 的 `6189d01`），`INDEX_SCHEMA_VERSION = 7`。核心五档由 `src/core/recommendations.ts` 定义，当前注册表与历史日志在 `src/core/metrics.ts` 合并；总览、列表、详情、报告、CLI、Cordis Service 和 Agent 工具共用同一结论。

验证：`npm run test:ci` 158/158，`pack:check` 通过（47 个文件、170.1 KB）。DSH 0.4 升级方案经 Kimi 3.2 Flash 评审后落地，隔离宿主与浏览器验收见 `docs/compatibility.md`。上一轮技能使用效率重构由 GPT-6-Luna 评审（总体 0.81 / 验收 0.97），见 `docs/decisions/2026-12-30-skill-disposition.md`。

下一步：发布 `v1.2.0`（push tag 走 release 工作流），profile 依赖切到 `v1.2.0` tgz 后重启宿主；旧派生索引会按 schema 7 自动重建，原始日志不变。方案已由 Kimi 3.2 Flash 评审（否决双 key 注入、采用单注入 + P19 归一化说明）。

最后决定：`review` 是至少 5 个曝光会话且零调用的精简排查候选，`keep` 只表示有使用证据，`unexposed` 不表示不需要；目录成本只报名称与描述累计字符，不冒充 token 或确定节省量。历史规格与视觉资产保持冻结，README 旧截图的重复副本已清理。

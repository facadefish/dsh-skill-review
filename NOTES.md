# NOTES
状态：v0.2.0 改名与单包重构已合入 main（#1 = squash b8ac4e5，分支已删）。#2 已按评审站步骤把 main 合并进 docs/review-checklist（c9c93da，普通推送，树与 440130b 完全一致），现 mergeable=MERGEABLE、CI 4 job success；#3 也已同步 base（ce075d2，树与 bd9cec7 完全一致），#4/#5 跟随，四个 PR 当前全部可合
目标：把仓库推进到可公开的 v0.2.0：评审站合并 #2 → 合并 #3–#5 → 补齐公开前检查（隐私、截图、仓库元数据）→ 打 tag
下次：等评审站复验并 squash 合并 #2（保留 docs/review-checklist 分支作为 #3 的 base），随后按 #3 → #4 → #5 顺序复验合并；合并完成后再决定是否需要在新 main 上做一次全量验收与 NOTES 收尾
技能：无
最后决定：栈式 PR 用「合并 base 分支 + 解冲突」保持树不变（#2 的树与 440130b 一致、#3 的树与 bd9cec7 一致），不用强推；冲突只在 DELIVERY.md 的 modify/delete，按 P0-2 决策保留删除。PII 三段仍一律不写回文档或 PR 描述
更新日期：2026-11-18

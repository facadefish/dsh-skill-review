# NOTES
状态：v0.2.0 改名与单包重构已完成；PR #1（main 基线）与 PR #2（REVIEW.md）均绿，待评审站合并。P0-1 已核对（main 仍无 .gitattributes，评审站未合并 → 跳过）；P0-2 内部文件去留已定，落在分支 docs/internal-files-policy
目标：把仓库推进到可公开的 v0.2.0：双站评审合并 #1/#2 → 补齐公开前检查（隐私、截图、仓库元数据）→ 打 tag
下次：评审站按 REVIEW.md 合并 PR #1、再合并 PR #2；开发站按顺序做 P0-3（数据目录迁移）、P0-4（package.json 元数据），每项一个分支一个 PR；栈改基 main
技能：无
最后决定：PROGRESS.md / DELIVERY.md 是本机工作日志与交付档案，不随公开仓库发布（git rm --cached + .gitignore 锚定）；NOTES.md 保留跟踪，因为项目状态由本项目 Git 保存；AGENTS.md 的 ~/assets-repo 契约段迁入未入库的 AGENTS.local.md，公开文档不再带本机路径
更新日期：2026-11-18

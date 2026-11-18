# NOTES
状态：v0.2.0 改名与单包重构已完成；PR #1（main 基线）与 PR #2（REVIEW.md）均绿，待评审站合并。P0-1 已核对（main 仍无 .gitattributes，评审站未合并 → 跳过）；P0-2 内部档案去留（PR #3）、P0-3 旧数据目录接管（PR #4）、P0-4 package.json 元数据均已落地，三个 PR 栈在 docs/review-checklist 之上
目标：把仓库推进到可公开的 v0.2.0：双站评审合并 #1/#2 → 补齐公开前检查（隐私、截图、仓库元数据）→ 打 tag
下次：等评审站合并 #1/#2 并把栈改基 main；P1 待逐条确认（README 截图、SECURITY/dependabot、tag 与 Release、/dev/rebuild 公开注册等）
技能：无
最后决定：package.json 的 repository/homepage/bugs 统一指向 github.com/facadefish/dsh-skill-review；`private` 保持 true（本项目不发 npm），keywords 与 GitHub topics 待公开后同步（topics 目前为空）。旧数据目录选「一次性复制接管」而非只读 fallback，旧目录保留作备份，复制失败回退旧目录并 warn
更新日期：2026-11-18

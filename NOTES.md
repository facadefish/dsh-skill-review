# NOTES
状态：v0.2.0 改名与单包重构已完成；PR #1（main 基线）与 PR #2（REVIEW.md）均绿，待评审站合并。P0-1 已核对（main 仍无 .gitattributes，评审站未合并 → 跳过）；P0-2 内部档案去留已落地并开 PR #3；P0-3 旧数据目录接管已实现（分支 fix/legacy-data-dir）
目标：把仓库推进到可公开的 v0.2.0：双站评审合并 #1/#2 → 补齐公开前检查（隐私、截图、仓库元数据）→ 打 tag
下次：提交 P0-3 并开 PR（base docs/internal-files-policy）；再做 P0-4 package.json 元数据；评审站合并 #1/#2 后把栈改基 main
技能：无
最后决定：旧数据目录选「一次性复制接管」而非只读 fallback——新目录不存在且旧目录存在时复制到 `<dataDir>.migrating` 再原子 rename，旧目录保留作备份，复制失败回退旧目录并 warn；自定义 dataDir 一律不接管。迁移代码必须保留旧目录名字面量，文档仍用「旧名（insight 后缀）」占位
更新日期：2026-11-18

# NOTES
状态：v0.2.0 改名与单包重构已完成；评审站复验 #1/#2 后各提一个阻断，已修复并推新 head：#1 = 6bb2ac7（删掉 DELIVERY.md 里写回 PII 字面量的那行，§4 检索归零）、#2 = 440130b（同一修复，且「改了什么」按 head 实际文件重写，覆盖 AGENTS.md / NOTES.md）。P0-2/P0-3/P0-4 的 PR #3/#4/#5 仍在栈上；#3 因 base 分支新增修复提交已显示 CONFLICTING，属预期
目标：把仓库推进到可公开的 v0.2.0：评审站合并 #1/#2 → 在合入后的 main 上重建 P0 栈 → 补齐公开前检查（隐私、截图、仓库元数据）→ 打 tag
下次：等评审站合并 #1/#2；随后在新 main 上重建 P0 栈（关闭 #3–#5，按 P0-2/P0-3/P0-4 原内容新开 PR），重建时同步刷新本文件；P1 待逐条确认（README 截图、SECURITY/dependabot、tag 与 Release、/dev/rebuild 公开注册等）
技能：无
最后决定：squash 合并会把栈式分支的合并基点留在旧 main，删除 DELIVERY.md / PROGRESS.md 的 PR 会与 main 上的修改形成 modify/delete 冲突 → P0 栈必须在新 main 上重建，不在旧分支上打补丁；PII 三段一律不写回文档，§4 用 printf 拼装正则（PR 描述同样遵守）
更新日期：2026-11-18

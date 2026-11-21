# NOTES
状态：v0.2.0 改名与单包重构已合入 main（#1 = squash b8ac4e5，分支已删）。#2 已按评审站步骤把 main 合并进 docs/review-checklist（c9c93da，普通推送，树与 440130b 完全一致），现 mergeable=MERGEABLE、CI 4 job success；#3 也已同步 base（ce075d2，树与 bd9cec7 完全一致），#4/#5 跟随，四个 PR 当前全部可合
目标：把仓库推进到可公开的 v0.2.0：评审站合并 #2 → 合并 #3–#5 → 补齐公开前检查（隐私、截图、仓库元数据）→ 打 tag
本轮增量（2026-11-19）：dsh 0.2.2 适配完成，提交 d76b836 → 250b894（5 个提交），分支 feat/dsh-0.2.2-compat（基于 chore/package-metadata，已推送）
- 运行时：`skills.snapshot()` 优先、`skills/change` 500ms 去抖刷新、`/dev/rebuild` 透出 rev、`/status` 增加 host；0.2.2 真正命中的适配点是 `user/message` 的 `runtime-context` 提醒过滤（snapshot/get/graph/rebuilt 等能力自 0.2.0-rc.2 起就有，不是 0.2.2 新增）。
- 旧设计：`legacy/v0.2.1/` 逐字节冻结（54 文件 522901 字节），锁 `legacy/v0.2.1.lock.json`，`tests/guard-legacy.test.mjs` 守卫。
- 分发：`install/targets.json` 双版本矩阵；`install/run.mjs` 自动探测 → 0.2.2-rc.3 装插件 0.2.2、0.2.1 装插件 0.2.0；不支持版本默认拒绝。
- 验证：`npm run test:ci` 135/135；临时 DSH_HOME scratch profile 实跑 0.2.2-rc.3，`/status` 200（host.release=0.2.2-rc.3、capabilities 全 true、registry.complete=true）、`/overview` 200、`/dev/rebuild` 返回 `rev=eb0f82594ee4`；`node install/run.mjs --profile verify2` 在临时 DSH_HOME 端到端实装 0.2.2 成功。
- 评审流程（2026-11-20）：已开 issue #7（需求）与 PR #8（`feat/dsh-0.2.2-compat` → `main`，`Closes #7`），mergeable=MERGEABLE / mergeStateStatus=CLEAN，CI 双 OS（ubuntu/windows × node 24）全绿；补提交 `0841372` 修 `tests/unit-install.test.mjs` 的跨平台路径（原用例在 Linux 上把 `C:\...` 当相对路径）。
- 本轮增量（2026-11-20）：方案八「便签编年史」视觉改造完成，issue #9 + PR #11（feat/visual-pinboard-chronicle-v8-clean → main，Closes #9，基于已合并的 #8=437ab04）。只改 src/client.js 的 CSS 模板字符串（58→966 行、17 分节、palette 双主题、容器查询）与 tests/client-mount 的色值白名单；六视图 × 浅色/深色 12 张评审截图在 docs/specs/assets/2026-11-20-visual-redesign-v8/；REVIEW.md §5.1 增加截图验收；文档 docs/specs/2026-11-20-visual-redesign-pinboard-chronicle-v8.md。npm run test:ci 135/135。
下次：等评审站评审并合并 PR #8（已合并，437ab04）与 PR #11；合并后按 `docs/upgrade-dsh-0.2.1-to-0.2.2.md` §6 复核 rc.4；填掉 `install/targets.json` 的 `source.baseUrl`/`registry` 两个占位符后接远端分发
技能：无
最后决定：双版本线用「根仓库 = 0.2.2 迭代 + legacy/v0.2.1 逐字节冻结」；分发矩阵是唯一事实来源，缺失的托管地址/registry 用占位符，不猜 URL。栈式 PR 用「合并 base 分支 + 解冲突」保持树不变（#2 的树与 440130b 一致、#3 的树与 bd9cec7 一致），不用强推；冲突只在 DELIVERY.md 的 modify/delete，按 P0-2 决策保留删除。PII 三段仍一律不写回文档或 PR 描述
更新日期：2026-11-20

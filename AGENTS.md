# AGENTS.md

给在本仓库工作的 AI/人类协作者的硬规则。**源码与测试是最终依据**；本文件与代码冲突时以代码为准。

## 仓库形态

- 这是一体的单包插件：根 `package.json` 是包清单，`src/` 是运行时源码（无构建步骤，Node 直接跑 ESM），`tests/` 是用例，`docs/` 是文档与冻结规格。
- 宿主通过 `link:` 指向仓库根；不要为了跑测试安装/卸载/禁用插件。
- 包是 `private`，不发布 npm；不要执行 `npm publish`。

## 必须先跑的

```bash
npm run test:ci   # 全量、单并发，提交前至少一次
npm test          # 全量、默认并行
```

改动解析/统计口径时，同步改 `tests/e2e-corpus.test.mjs` 里写死的十五个字段与七项汇总，并在 PR 里说明理由。

## 不变量

1. 会话日志只读；采集只追加到 `<dataDir>`。
2. 曝光（`catalog`）与加载（`load`）是两种事实，不得混用。
3. `republish` 按目录哈希判定，不按消息条数。
4. 失败只在技能调用带 `error` 时计数。
5. 比率必须带分子分母；分母为 0 写「不可获得」。
6. 证据分档：事实 / 推定 / 不可观察 / 当时未安装插件。

## 隐私红线

- 不提交真实 session id、盘符路径、项目名，或含它们的扫描快照。
- 测试只写 `.tmp/`；`tests/guard-sessions.test.mjs` 会检查是否写入 `~/.dsh`。
- 提交前跑 `docs/privacy-and-auth.md` §4 的脱敏检索，期望零命中。

## 改动边界

- 冻结文件（`scan-skills.mjs`、`docs/specs/` 两份规格）只在明确要求时改；改完必须重算 `tests/fixtures/frozen-baseline.json` 的哈希。
- 鉴权改动必须同步 `tests/unit-auth.test.mjs` 的四类场景（坏 Origin、跨站、无 Origin、token 缺失/正确）。
- 不改页面字段含义或路由而不更新 README 与 `docs/architecture.md`。

## 提交与 PR

- 分支 `feat/…`、`fix/…`、`docs/…`；不直接推 `main`，不强推。
- 提交信息用祈使句；PR 填「改了什么 / 对应需求条目 / 证据 / 回滚」。
- 证据贴原始输出（测试通过数、curl 状态码），不要只写「已修复」。


<!-- assets-repo:project -->
## 外部大脑与项目接续

- 中央资产库：`~/assets-repo`；项目状态由本项目 Git 保存。
- 开工先读 `NOTES.md`，恢复状态、目标、下一步和最后决定。
- 项目初始化/接续、会话收尾、技能管理或资产整理时，使用共享全局 `assets` 技能；未自动触发时，读取 `~/.agents/skills/assets/SKILL.md` 并遵循。
- 项目专属事实、规则和能力留在本项目；只有可跨项目复用且有证据的内容才回馈中央 facts/proven。
- 收尾时按共享 assets 协议**主动询问**是否记录 proven/templates：先给身份、项目 commit、验证结果与拟写入 diff，分别询问，尊重拒绝。
- **每完成一个可验收增量**即按 assets 协议收尾，**不扩展新任务**；**预算不足**时先**保存状态**并**收尾**，不把半成品留在会话里。
- 不自动升级项目技能；修改技能后重算实际项目副本的 `name@sha8` 并更新 NOTES。
- 项目结构检查（必须 0 errors 且退出 0；项目自己的测试/构建仍须另跑，不能用它替代任务验收）：
  ```bash
  node "~/assets-repo/skills/owned/assets/scripts/check.mjs" --repo "~/assets-repo" --project "."
  ```
- 项目 AGENTS、NOTES 和 `.agents/skills/` 随项目 Git 演进，中央初始化不得覆盖项目后续修改。
<!-- /assets-repo:project -->
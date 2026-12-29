# 评审清单

> 合并前的最后一道门。评审在独立的评审站进行：**只读、只跑测试、只合并**；发现的问题回到开发站修，不在评审站直接改代码。
> 与 `AGENTS.md` 冲突时以源码和测试为准。

## 0. 角色边界

- [ ] 评审站工作区干净（`git status` 无改动），没有顺手改代码。
- [ ] 这次只做 review / merge；要修的项以 review comment 或新 PR 回到开发站。

## 1. PR 元信息

- [ ] 标题能看出行为变化。
- [ ] 描述四段齐全：改了什么 / 对应需求条目 / 证据 / 回滚。
- [ ] 关联 issue 用 `Closes #n`（合并后自动关闭；不要两边手动关）。

## 2. 范围与冻结文件

- [ ] diff 只覆盖声明范围，没有夹带重构或全量格式化。
- [ ] 冻结文件未被改动：`scan-skills.mjs`、`docs/specs/` 下全部规格与视觉资产。若必须改，`tests/fixtures/frozen-baseline.json` 是否同步重算并在 PR 里说明理由？
- [ ] 新增根文件已加入 `tests/guard-whitelist.test.mjs` 的白名单。

## 3. 口径与不变量

- [ ] 曝光（catalog）与加载（load）仍是两种事实，没有混用。
- [ ] republish 仍按目录哈希判定；失败仍只在技能调用带 `error` 时计数。
- [ ] 比率带分子分母；分母为 0 写「不可获得」。
- [ ] 改口径时，`tests/e2e-corpus.test.mjs` 的固定字段与汇总同步更新，PR 里说明理由；分档变化还须覆盖阈值、pending、零曝光与注册表独有技能。

## 4. 隐私

- [ ] 按 `docs/privacy-and-auth.md` §4 的检索方式复核，零命中。
- [ ] 无真实 session id、盘符路径、项目名；扫描快照未入库。
- [ ] 测试只写 `.tmp/`，没有写 `~/.dsh`。

## 5. 测试

- [ ] 评审站干净检出后复验 `npm run test:ci`，贴原始通过数。
- [ ] CI 双 OS（ubuntu / windows）全绿。
- [ ] 新增或修改的行为有对应用例；测试不依赖本机缓存。

### 5.1 视觉改动（如涉及样式）

- [ ] PR 附真实浏览器截图：所有受影响视图逐页，浅色与深色各一组；截图含页头与主内容，能与本次验收条目逐条对照。
- [ ] 截图与 `docs/specs/` 视觉文档的验收清单一一对应；缺项（如无真实数据的模块）须在 PR 说明原因。
- [ ] 无 `@keyframes`、无持续动画，且提供 `prefers-reduced-motion: reduce` 降级。

## 6. 鉴权与接口

- [ ] 改鉴权时，四类场景都有用例：坏 Origin 403、跨站 403、无 Origin 放行、token 缺失/正确 401/200。
- [ ] 不改页面字段含义或路由；确需改时 README 与 `docs/architecture.md` 已同步。

## 7. 文档与版本

- [ ] README / CONTRIBUTING / CHANGELOG 与行为一致。
- [ ] 版本号是否该动：行为变化升 minor，修复升 patch。

## 8. 合并

- [ ] 用仓库惯例合并（squash 或 merge commit），不 force push。
- [ ] 合并后确认：`main` 已更新、关联 issue 自动关闭、远端分支可删。
- [ ] 需要重启宿主才生效的改动，明确告知用户「已合并，待重启」。

## 快速命令

```bash
git fetch origin && git switch main && git pull --ff-only
gh pr view <n>
gh pr checks <n>
git switch -c review/pr-<n> origin/<head>
npm run test:ci
gh pr diff <n>
gh pr merge <n> --squash
```

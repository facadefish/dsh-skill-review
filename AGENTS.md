# AGENTS.md

给在本仓库工作的 AI/人类协作者的硬规则。**源码与测试是最终依据**；本文件与代码冲突时以代码为准。

## 仓库形态

- 这是一体的单包插件：根 `package.json` 是包清单，`src/` 是运行时源码（无构建步骤，Node 直接跑 ESM），`tests/` 是用例，`docs/` 是文档与冻结规格。
- 宿主通过 `link:` 指向仓库根；不要为了跑测试安装/卸载/禁用插件。
- 包是 `private`，不发布 npm；不要执行 `npm publish`。
- 只有一条代码线：插件 0.3.0 支持 DSH `>=0.2.1-rc.2 <0.3.0`。不要重新引入按宿主版本分发多份代码的机制。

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
4. 同一事实只有一个字段名、一个公式、一处定义。新增字段前先搜同义词。
5. 比率必须带分子分母；分母为 0 写「不可获得」。
6. 证据是稳定代码（`kind` / `source` / `reason`），中文文案只在客户端查表。
7. 只做观察：不评分、不建议、不做 A/B、不调用模型总结、不自动决策。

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

## 维护者本机约定（不入库）

公开仓库不携带维护者本机的资产库 / 接续配置。维护者本机若存在 `AGENTS.local.md`（已被 `.gitignore` 排除），开工时按其中的约定执行；该文件不属于仓库内容，其他环境忽略本节即可。

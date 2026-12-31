# AGENTS.md

给在本仓库工作的 AI/人类协作者的硬规则。**源码与测试是最终依据**；本文件与代码冲突时以代码为准。

## 仓库形态（v1.2.0）

- 公开开源单包插件 + 独立 CLI：根 `package.json` 是公开清单，源码在 `src/`（严格 TypeScript + TSX），`npm run build`（`esbuild` + `tsc`）产出预构建产物 `lib/` 与 `.d.ts`，`tests/` 是验证套件，`locale/` 是宿主插件目录元数据，`docs/` 是文档与历史基线。
- 面向 DSH `0.2.2`、`0.2.3`、`0.3.x` & `0.4.x`（Node ≥ 24.9），无任何外部运行时依赖（使用 Node 24 原生 `node:sqlite` / `node:zlib` / `node:worker_threads`）。
- 宿主通过 `link:` 指向仓库根（先跑 `npm run build`），或通过 GitHub Release 预构建 `.tgz` / `dshmarket` 安装。

## 必须先跑的

```bash
npm run test:ci   # typecheck + build + 全量单并发测试 + pack:check（提交前必跑）
npm test          # 默认并行测试
npm run benchmark # 在本机 ~/.dsh/sessions 上只读基准测试
```

改动解析/统计口径时，同步核验 `tests/e2e-corpus.test.mjs` 与 `tests/diff-and-workflow.test.mjs`，并在 PR 里说明理由。

## 不变量

1. 会话日志只读；采集只追加到 `<dataDir>`。
2. 曝光（`catalog`）与加载（`load`）是两种事实，不得混用。
3. 目录版本按目录内容哈希判定，不按消息条数。
4. 同一事实只有一个字段名、一个公式、一处定义。新增字段前先搜同义词。
5. 比率必须带分子分母；分母为 0 写「不可获得 / Unavailable」。
6. 证据是稳定代码（`kind` / `source` / `reason`），中英文案只在客户端查表。
7. 分档只能由 `classifySkill()` 按公开阈值确定性生成：不打黑盒分、不调模型生成运行时结论、不自动修改用户文件；`review` 是精简排查候选，`keep` 是使用证据，`unexposed` 不得解释为不需要。
8. 当前注册表与历史日志必须分开标注；目录成本只使用 `catalogChars` 的名称与描述累计口径，不冒充 token 或确定节省量。

## 隐私红线

- 不提交真实 session id、盘符路径、项目名，或含它们的扫描快照。
- 测试只写 `.tmp/`；`tests/guard-sessions.test.mjs` 会用写探针检查是否写入 `~/.dsh`。
- 提交前跑 `npm run pack:check` 与 `docs/privacy-and-auth.md` §4 脱敏检索，期望零命中。

## 改动边界

- 冻结历史基线（`scan-skills.mjs`、`docs/specs/`）保持原样；如需变更须重算 `tests/fixtures/frozen-baseline.json`。
- 鉴权改动必须同步 `tests/unit-auth.test.mjs` 四类场景（坏 Origin、跨站、无 Origin、token 缺失/正确）。
- 修改路由、页面字段含义或 CLI 参数时同步更新 `README.md`、`README_en.md` 与 `docs/architecture.md`。
- 不在客户端引入 `@keyframes` 持续动画，保留 `prefers-reduced-motion: reduce` 降级，样式只走宿主 `--dsw-*` 语义令牌。

## 提交与 PR

- 分支 `feat/…`、`fix/…`、`refactor/…`、`docs/…`；不直接推 `main`，不强推。
- 提交信息用祈使句；PR 填「改了什么 / 对应需求条目 / 证据 / 回滚」。
- 证据贴原始输出（测试通过数、benchmark、pack:check）。

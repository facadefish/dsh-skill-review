# 贡献指南

## 先读这三条

1. **插件目录是宿主正在用的代码**：`src/` 通过 `link:` 被宿主引用。不要为了跑测试去安装、卸载、禁用插件，也不要在开发过程中写 `~/.dsh` 下除插件数据目录以外的内容。
2. **冻结文件只读**：`scan-skills.mjs`、`docs/specs/` 下的两份规格、`tests/fixtures/frozen-baseline.json` 是评测基线的一部分，改它们等于改考卷。
3. **真实数据不入库**：不要提交真实 session id、本机盘符路径、项目名，或包含它们的扫描快照。需要复现请用 `tests/fixtures/corpus/` 的合成语料。

## 开发流程

```bash
npm test          # 全量，默认并行
npm run test:ci   # 全量，单并发（与 CI 一致，提交前至少跑一次）
```

- 新增行为先加用例；修口径先改断言并说明理由。
- 测试产物统一落在 `.tmp/`，不要写到仓库根目录或用户目录。
- 改动 `lib/api.js` 的鉴权逻辑时，同步补 `tests/unit-auth.test.mjs` 的四种场景（坏 Origin、跨站、无 Origin、token 缺失/正确）。

## 提交与 PR

- 分支：`feat/...`、`fix/...`、`docs/...`；不直接推 `main`，不强推。
- 提交信息用祈使句，例如 `feat: add bearer token gate`。
- PR 必须填 `.github/pull_request_template.md` 的四段：改了什么、对应需求条目、证据、回滚。
- 合并前逐项过 [`REVIEW.md`](REVIEW.md) 的清单；评审在独立评审站进行，只读、只合并。
- 证据优先贴**原始输出**（测试通过数、curl 状态码、扫描数字），不要只写「已修复」。

## 口径约定

- 「目录曝光」和「被加载」是两件事，任何统计字段都要能指出它来自 `catalog` 还是 `load`。
- republish 按目录内容哈希判定，不按消息条数。
- 失败只在技能调用带 `error` 时计数；工具返回普通文本不算失败。

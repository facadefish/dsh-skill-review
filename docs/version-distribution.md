# 版本自动分发与安装

插件同时维护两条版本线：

| 目标 id | 插件版本 | 适配 dsh | 源码 | 产物 |
| --- | --- | --- | --- | --- |
| `dsh-0.2.2` | `0.2.2` | `>=0.2.2-rc.1 <0.3.0` | 仓库根（当前迭代） | `dist/dsh-0.2.2/dsh-skill-review-0.2.2.tgz` |
| `dsh-0.2.1` | `0.2.0` | `>=0.2.0-rc.2 <0.2.2` | `legacy/v0.2.1`（逐字节冻结） | `dist/dsh-0.2.1/dsh-skill-review-0.2.0.tgz` |

矩阵是唯一事实来源：`install/targets.json`。改版本范围只改这一处。

## 1. 工作方式

```
探测 dsh 版本 → 匹配矩阵 → 校验目标与源码一致 → 解析安装源 → remove（忽略失败）→ add
```

### 1.1 探测顺序（`install/detect.mjs`）

1. `--dsh-version <ver>`（显式，离线/容器场景）
2. `$DSH_VERSION`
3. `$DSH_INSTALL_DIR/package.json` 的 `version`（本机：`apps/cli`）
4. `node $DSH_INSTALL_DIR/lib/bin.js --version`
5. `dsh --version`（PATH）
6. `$DSH_BIN --version`

全部失败 → 退出码 `3`，提示「无法识别当前 dsh 版本，可用 `--dsh-version` 显式指定」，**不猜版本**。

版本串归一：`0.2.2-rc3` 与 `0.2.2-rc.3` 视为同一版本（dsh 的目录名与 CLI 输出写法不同）。

### 1.2 选择与不支持策略（`install/select.mjs`）

按矩阵顺序取第一个命中的目标。不在任何区间时按 `unsupported.default`：

| 策略 | 行为 |
| --- | --- |
| `refuse`（默认） | 退出码 `2`，打印支持矩阵；不写 profile |
| `legacy` | 装最旧的目标（`dsh-0.2.1`），响应里标 `fallback: true` |
| `newest` | 装最新的目标（`dsh-0.2.2`），标 `fallback: true` |

选择后会跑 `verifyTarget()`：`source` 目录的 `package.json` 必须与矩阵的 `pluginVersion` 一致，防止「矩阵写 0.2.2、源码还是 0.2.1」的漂移被静默装出去。

### 1.3 安装命令形态（0.2.2 的两条硬规则）

- `dsh plugin` 只在转发 pnpm 参数**之前**读 `--profile`（`v0.2.1-alpha.1/plugin-option-placement`）：
  必须是 `dsh plugin --profile <name> add <spec>`，不能是 `dsh plugin add <spec> --profile <name>`。
- 0.2.1-alpha.2 起对已安装包直接 `add` 会失败（`already-installed`）：
  固定先 `remove dsh-skill-review`（不存在则忽略），再 `add`。

## 2. 使用

```bash
# 推荐：一条命令，自动探测 + 选择 + 安装
node install/run.mjs --profile web
node install/run.mjs --dry-run          # 只打印计划

# 等价的底层命令
node install/install.mjs --check                     # 只探测与选目标
node install/install.mjs --list-targets              # 打印支持矩阵
node install/install.mjs --dsh-version 0.2.1         # 手动指定版本
node install/install.mjs --link                      # 开发：link: 源码目录
node install/install.mjs --from <path|url|spec>      # 指定安装源
```

Windows 包装：`.\install\install.ps1 -Profile web -DryRun`；POSIX：`sh install/install.sh`。

退出码：`0` 成功、`1` 用法错误、`2` 版本不支持、`3` 无法识别版本、`4` 安装失败。

## 3. 构建产物

```bash
node install/build.mjs          # 打两个 tarball 到 dist/
node install/build.mjs --check  # 只校验产物齐全（CI 用）
```

`npm pack` 只打包 `files` 白名单（`src/` + `cordis.patch.yml`），本包 `private: true`，**永不 `npm publish`**。

## 4. 旧版冻结与校验

`legacy/v0.2.1/` 是从提交 `404b907` 用 `git archive` 取出的 0.2.1 线完整工作树（54 个文件，522 901 字节），锁文件 `legacy/v0.2.1.lock.json` 记录每个文件的 sha256 与字节数。

- 校验：`node tools/legacy-lock.mjs`（`tests/guard-legacy.test.mjs` 在每次 `npm test` 里跑）。
- 变更：只有明确要求才动 `legacy/`；改完必须 `node tools/legacy-lock.mjs --write` 重算锁，并在 PR 说明理由。
- 冻结范围不含仓库治理文件（`AGENTS.md`、`.github/` 等）：nested `AGENTS.md` 会被宿主当作工作区指令注入，`legacy/` 只保留插件本体。

## 5. 回滚

装载错版本时：

```bash
dsh plugin --profile <name> remove dsh-skill-review
node install/install.mjs --dsh-version <目标版本> --profile <name>
```

数据目录（`<dshHome>/skill-review`）不随版本回滚删除；`SCHEMA_VERSION` 不一致时插件会标过期并重建索引，原始采集保留。

## 6. 待补充（占位符）

以下信息缺失，代码里以占位符标注，替换后才能用于远端分发：

| 项 | 位置 | 当前值 |
| --- | --- | --- |
| 安装产物托管地址 | `install/targets.json` → `source.baseUrl` | `待补充：安装产物托管地址（例如 https://example.com/dsh-skill-review）` |
| 私有 npm registry | `install/targets.json` → `source.registry` | `待补充：私有 npm registry 地址（若改走 registry 分发）` |
| 发布/上传流水线 | — | 待补充：构建产物如何上传到上述地址（CI job / 手动） |
| 未支持版本的回退策略 | `install/targets.json` → `unsupported.default` | `refuse`（可改 `legacy` / `newest`） |

> 当前默认走**本地 tarball**（`source.type = "local-artifact"`），不需要上述地址即可在本机完成安装验证。

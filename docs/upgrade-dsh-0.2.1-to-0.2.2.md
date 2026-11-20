# dsh 0.2.1 → 0.2.2 升级调研与适配记录

> 适配基准：本机 `0.2.2-rc.3`（`apps/cli` 实测 `--version` 输出 `0.2.2-rc.3`）。
> 参考版本：`0.2.2-rc.4`（git tag `dsh-v0.2.2-rc.4` = `3f321d32bfe382212a8ed8785c1d47a5a300aa23`；本机工作树是 rc.3，rc.4 只在 tag 里）。
> 结论先行：旧插件（0.2.0，0.2.1 时代）依赖的 13 项宿主 API 在 0.2.2-rc.3 **全部保留，没有移除、改名或签名破坏**。真正要动的是：`engines` 声明、`user/message` 的运行时上下文过滤（唯一统计口径偏差）、宿主版本上报（不猜版本线）、安装命令形态与版本分发。

## 1. 版本事实

| 项 | 值 | 来源 |
| --- | --- | --- |
| 本机 dsh | `0.2.2-rc.3` | `node apps/cli/lib/bin.js --version` |
| 最新发布（用户口径） | `0.2.2-rc.4` | 任务输入 |
| rc.4 tag | `dsh-v0.2.2-rc.4` = `3f321d32bf`（2026-11-17） | `git rev-parse` / `git tag -l` |
| 升级指南目录（工作树） | `v0.1.7-rc.2` … `v0.2.2-rc.1` | `docs/upgrade-guide/` |
| rc.4 相对 rc.3 的额外指南 | `v0.2.2-rc.3/deepseek-refusal-code`（LLM 拒答错误码 `MALFORMED_RESPONSE` → `CONTENT_REFUSED`） | `git show dsh-v0.2.2-rc.4:docs/upgrade-guide/...` |
| `SESSION_FORMAT_VERSION` | `4` | `packages/core/session/src/types.ts:90` |
| 客户端模块加载协议 | `window.__ModuleLoader__.load({id,factory})` | `packages/extensions/cordis-client-runner/lib/types/client/runtime.js:209` |

指南的读法（来自 dsh-doc `references/upgrading.md`）：`upgrade-guide/v<T>/` 描述「离开 vT 时引入的破坏」。本机 checkout 是 `0.2.2-rc.3`，因此 `v0.2.2-rc.1/` 及更早目录的条目就是 rc.3 已包含的破坏面。

## 2. 0.2.1 → 0.2.2 的破坏性变更（指南逐条对照）

| 指南条目 | 变更 | 对本插件 | 处理 |
| --- | --- | --- | --- |
| `v0.2.1-alpha.3/plugin-engines-dsh` | `engines.dsh` 单独决定兼容性，忽略 `@deepseek-ai/dsh` peer；非字符串 `engines.dsh` 使清单不可读并被拒 | **命中**：旧清单写 `>=0.2.0-rc.2`，与新宿主不符 | 改为 `>=0.2.2-rc.1 <0.3.0` |
| `v0.2.1-rc.2/node-24` | DSH 要求 Node.js ≥ **24.9** | **命中**：旧 `engines.node` 是 `>=24`，边界过松 | 收紧为 `>=24.9` |
| `v0.2.1-alpha.1/plugin-option-placement` | `dsh plugin` 只在转发 pnpm 参数**之前**读 `--profile` | **命中**（安装脚本） | 分发器固定生成 `dsh plugin --profile <p> add|remove ...` |
| `v0.2.1-alpha.2/plugin-install-over-installed` | 对已安装包 `add` 直接失败 `already-installed`，不改 profile | **命中**（升级/重装路径） | 安装器固定「先 remove（失败忽略）→ 再 add」 |
| `v0.2.1-rc.2/session-store-writes` | Store 接管的 Session 在 `session/created` 分发完成前拒绝写入；`session/created` 期间 `ctx.agents.get()` 返回 `undefined`；**setup 事件也会投递给 Session 的实时订阅方** | **部分命中**：旁路采集会多收到 setup 事件；`session/created` 回调只刷新注册表，不写 Session、不查 Agent | 无需改：`capture.toLine()` 对未知 `event.type` 落 `t:'event'`，已容错；保持「created 回调不写 Session」的约束 |
| `v0.2.2-rc.1/runtime-context-reminders` | 新增 `user/message` 且 `source.kind:'runtime-context'`，正文包在 `<system-reminder>` 内；清空提醒为 `form:'snapshot'`、`sections: []` | **命中**：旧 `src/lib/parse.js` 的兜底分支会把运行时提醒计入用户消息，影响 `users`/首末用户文本与任务型统计 | 已改为仅 `source.kind === 'user'`（或缺 `source` 的旧记录）才算用户消息 |
| `v0.2.1-rc.3/independent-session-forks` | 普通 fork 不再写 `parentSession`；用 `header.origin === 'subagent'` 识别子代理 | 不命中：插件已按 `header.origin === 'subagent' || delegationDepth > 0` 判定，`parent` 缺失存 `null` | 保持现状，不新增「必须有 parentSession」校验 |
| `v0.2.2-rc.1/plugin-update-method` | `BundleInfo.updatable` → `update?: 'registry'|'git'`；新增 `unexpected-package` | 不直接使用 `BundleInfo` | 文档记录，安装器不依赖该字段 |
| `v0.2.1-alpha.1/web-listener-trust-config` | `webRuntime` 被 `webStartup` 取代；监听地址不许通配符 | 插件不 inject `webRuntime` | 不受影响 |
| `v0.2.1-rc.2/webserver-index-peer` | `renderIndex(html, peer)`、`collectIndexInjections(peer)` 增加 peer | 插件未调用 | 不受影响 |
| `v0.2.2-rc.1/session-append-overloads` | 替换 `Session.append` 需实现单事件 + 数组两个重载 | 插件只监听 `session/event`，不替换 append | 不受影响 |
| `v0.2.2-alpha.2/fs-observation-policy-default-off` | `fs-observation-policy` 默认关，写文件不再要求先 read | 与插件无关 | 不受影响 |
| `v0.2.2-rc.3/deepseek-refusal-code`（仅 rc.4 tag） | DeepSeek 流式拒答的错误码从 `MALFORMED_RESPONSE` 改为 `CONTENT_REFUSED` | 与插件无关：不解析 LLM 错误终止块 | 不受影响 |

## 3. 插件失效项清单

| # | 旧设计（0.2.1 时代） | 0.2.2 现状 | 失效原因 | 修复 |
| --- | --- | --- | --- | --- |
| F1 | `engines.node: ">=24"` | 宿主最低 Node 24.9 | 声明过松，可能装到不满足的环境 | 改 `>=24.9` |
| F2 | `engines.dsh: ">=0.2.0-rc.2"` | 0.2.2 线从 `0.2.2-rc.1` 起 | 旧声明会被 0.2.2 接受，但无法表达「这是 0.2.2 线构建」；旧链路需要自己的包 | 改 `>=0.2.2-rc.1 <0.3.0`；0.2.1 线由 `legacy/v0.2.1`（插件 0.2.0）承接 |
| F3 | `user/message` 兜底分支：任何带文本的非 skill 消息都算用户消息 | 0.2.2-rc.1 起 `runtime-context` 提醒也走 `user/message` | **统计口径失效**：提醒文本被计入 `users`、`firstUserText`/`lastUserText`，任务型推断被污染 | `src/lib/parse.js` 仅接受 `source.kind === 'user'` 或缺 `source` 的旧记录 |
| F4 | 无宿主版本上报 | `clientModules.graph().release.version` 可读（自 0.2.0-rc.2 起） | 非失效，是新增可观测性：页面需要知道「哪些能力不可用」 | 新增 `src/lib/compat.js`，`/status` 暴露 `host`；**读不到版本就标 `unknown`，不按能力猜线** |
| F5 | 无版本分发 | 用户可能装到错误版本线 | 旧包在 0.2.2 上 `engines.dsh` 虽满足但语义不对；0.2.1 需要旧包 | 新增 `install/` 分发层（见 `docs/version-distribution.md`） |

### 3.1 属于增强、不是 0.2.2 修复的项

以下能力**不是 0.2.2 新增**（源码核对 `dsh-v0.2.0-rc.2` 起即存在），升级文档不把它们记作破坏面：

- `skills.snapshot({cwd})`、`skills.get()`、`skills/change`、`clientModules.graph()`。
- `clientModules.rebuilt(id)` 自 0.2.0-rc.2 起就返回 `string | undefined`（当前 artifact rev），不是 0.2.2 才从布尔改的。
- 技能注册表的分层（全局层 + agent preset 层）自 0.2.0-rc.2 起就有；`skills.list()` 本身就是 `snapshot().skills` 的包装。插件优先用 `snapshot()` 是为了拿到 `complete`，属于增强。

### 明确不命中的项（已核对，避免过度改动）

- `webServer.register` 的 prefix 路由形态：`WebRoute = { kind: 'exact'|'prefix', path, handler(req,res) }`，**未变**。
- `session/event`、`session/created` 事件名与签名：**未变**（`session-store-writes` 只改时序与投递范围，不改签名）。
- 会话日志实际路径是 `$DSH_HOME/sessions/<mangled-cwd>/<session-id>/session.v4.jsonl.zstd`，`SESSION_FORMAT_VERSION = 4`，**0.2.2 未变**；插件 `src/lib/logfile.js` 已按嵌套路径解析。
- `workspaceChanges.summary(sessionId, seq)`、`tokenMeter.estimateMessage(message)`：**未变**。
- 客户端 `window.__ModuleLoader__.load({id, factory})`：**未变**。
- 槽位注册：`main`（keyed）与 `sidebar.panellist`（list，registration `{id, order, label}`）：**仍匹配**。

## 4. 代码层面的适配

| 文件 | 改动 |
| --- | --- |
| `src/lib/compat.js`（新增） | `describeHost()`：宿主版本、版本线（仅来自 `release.version`，读不到为 `null`/`unknown`）、8 项能力、缺失清单、`skills/change` 是否可用 |
| `src/lib/registry.js` | `snapshotRegistry` 优先 `skills.snapshot()`（可取 `complete`）；形状不全或抛错才退回 `list()` |
| `src/index.js` | 装配 `host`；新增 `skills/change` 去抖刷新 effect；返回句柄暴露 `host` |
| `src/lib/api.js` | `/status` 增加 `host` 与 `registry.complete`；`/dev/rebuild` 透出 `rebuilt()` 返回的 artifact rev |
| `src/lib/parse.js` | `user/message` 只把 `source.kind === 'user'`（或缺 `source`）计入用户消息 |
| `src/lib/config.js` | `PLUGIN_VERSION` → `0.2.2` |
| `package.json` | version／engines／`dist:build` 脚本 |

## 5. 验证证据（本机 0.2.2-rc.3，真实宿主）

临时 `DSH_HOME` 建 scratch profile（`--from-default-profile web`），装 `dist/dsh-0.2.2/dsh-skill-review-0.2.2.tgz`，`--port 3099` 启动：

```
GET /api/dsh-skill-review/status          → HTTP 200
  version: 0.2.2
  registry: { skills: 5, complete: true }
  host: { release: "0.2.2-rc.3", line: "0.2.2", lineSource: "release",
          capabilities: 8 项全 true, unavailable: [], skillsChange: true }

POST /api/dsh-skill-review/dev/rebuild    → {"ok":true,"rebuilt":true,"rev":"eb0f82594ee4"}
GET  /api/dsh-skill-review/overview       → HTTP 200
```

测试：`npm run test:ci` → **135 pass / 0 fail**（Node v24.15.0）。

## 6. 遗留与待补充

- `0.2.2-rc.4` 只在 git tag 里；它相对 rc.3 多一条 `v0.2.2-rc.3/deepseek-refusal-code`（LLM 拒答错误码），已核对与本插件无关。`engines.dsh` 上界 `<0.3.0` 已把 rc.4 收进支持范围。
- `v0.2.2-rc.2`、`v0.2.2-rc.3`、`v0.2.2-rc.4` 的指南目录不在 rc.3 工作树中；rc.2/rc.3 自身引入的破坏没有可读指南，结论以源码核对为准。
- 分发所需的托管地址与 registry 仍是占位符，见 `docs/version-distribution.md` §6。

# 隐私与鉴权

插件读的是**本机会话日志**，这是隐私敏感数据。本页说明采集范围、落盘内容、鉴权矩阵与威胁模型；实现以 `src/host/api.ts` 的 `enforceHostAdmission()` / `authorize()` 与 `src/host/capture.ts` 为准。

## 1. 采集范围

| 数据 | 是否采集 | 说明 |
| --- | --- | --- |
| 会话事件 | 是 | `session/event` 的增量子集，追加到 `<dataDir>/capture/<id>.jsonl` |
| 技能目录文本 | 是（截断） | 用于计算目录哈希与 `catalogChars` |
| 技能调用参数 | 是（截断） | 用于显示加载了什么、字符数 |
| 用户消息 | 是（截断 400 字） | 触发实例记 `trigger.userSeq`，并把**截断到 400 字**的前一条用户消息存进 `<dataDir>/index.sqlite` 的实例快照（`moment.userText`），不保存完整对话 |
| 文件路径（workspace 改动） | 仅文件名列表 | 只在安装插件之后的新会话可得 |
| 模型回复正文 | 是（截断 400 / 240 字） | 实例快照里的 `moment.assistantText`（400 字）与 `impact.assistantExcerpt`（240 字）随 `<dataDir>/index.sqlite` 落盘，不保存完整回复 |
| 导出报告（`/report`、`/export`） | 默认脱敏 | `/report?format=md|json|html` 与默认 `/export` 均递归脱敏盘符路径、家目录路径与会话 UUID；原始未脱敏导出需显式传 `/export?raw=1` |
| 网络请求 | 否 | 插件不发起任何外部请求 |

所有存储都在 `<dshHome>/skill-review/` 下；数据不会离开本机（插件不调用任何模型、不发起外部请求）。

## 2. 鉴权矩阵

DSH 0.3 的 WebServer 对路由默认执行 `auth: 'required'`。本插件显式注册为 `auth: 'anonymous'`，让下面既有的 CLI/token 分流能够执行；这不跳过认证：请求进入 `handle()` 后、路由匹配之前仍依次过 `enforceHostAdmission(req, method)` 与 `authorize(req, method)`：

| 条件 | 结果 |
| --- | --- |
| `OPTIONS` | 放行（预检） |
| DSH 宿主准入（0.2.x 的 `connection.requestRejection` / 0.3+ 的 `connection.admit`）返回 `403` | `403 forbidden`（宿主拒绝 Host/Origin，无条件生效） |
| 宿主返回 `401`，且请求带浏览器标记（`Origin` / `Sec-Fetch-*` / `Cookie`） | `401 unauthorized`（浏览器没有 DSH 宿主会话） |
| 宿主返回 `401`，但无浏览器标记（本地 CLI / 脚本） | 继续走插件自己的 Origin/Bearer 规则 |
| 宿主返回 `401`，浏览器请求带有效插件 Bearer token（token 模式开启） | 放行（0.2.2 的显式兜底） |
| 宿主 `admit()` 返回 `503` | `503 auth_unavailable`（认证服务暂不可用，原样上报） |
| 宿主准入层抛错 | `403 forbidden`（失败关闭） |
| `Origin` 存在且与宿主 origin 不一致 | `403 forbidden` |
| `Origin` 存在但宿主 `getOrigin()` 缺失或抛错（默认 `http.trustForwardedOrigin = false`） | `403 forbidden`（失败关闭） |
| `Sec-Fetch-Site: cross-site` | `403 forbidden` |
| token 模式关闭 | 放行 |
| token 模式开启，缺 `Authorization` / 格式不是 `Bearer <token>` | `401 unauthorized` |
| token 模式开启，token 不匹配 | `401 unauthorized` |
| token 文件读不到或创建失败 | `503 auth_unavailable`（响应体不回显绝对路径） |
| 同源、同站、无 `Origin` 的本地请求 | 放行 |

token 模式默认关闭。开启后：

- 可用 `http.token` 显式配置；未配置时首次请求懒生成 64 位 hex，写入 `<dshHome>/skill-review/token`（`0600`）。
- 比较用 `sha256` + `timingSafeEqual`，避免长度与短路泄露。
- 403 发生在路由之前，因此**未知路径 + 坏 Origin 也是 403，而不是 404**。
- 插件内置 UI 在收到 `401 unauthorized` 时会展示令牌解锁卡片：用户粘贴本机 token 后，前端仅保存在当前标签页 `sessionStorage`（不写入 URL 查询串），并通过 `Authorization: Bearer <token>` 请求全部 REST 接口、流式 SSE（`fetch` 流）与脱敏报告下载。
- 宿主准入层在 DSH 0.2.x 是 `connection.requestRejection`（只认浏览器会话 cookie，没有 Bearer 形态），因此浏览器请求必须带宿主会话，本地 CLI 与显式插件 token 仍可用；DSH 0.3 起改用 `connection.admit()`，返回 `{ peer }` 或 `{ rejection: 401 | 403 | 503 }`，插件按同一矩阵映射。

## 3. 威胁模型

**假设**：本机用户完全可信；局域网与浏览器里的其它站点不可信。

| 攻击者 | 宿主准入层 | Origin 检查 | token 模式 | 结论 |
| --- | --- | --- | --- | --- |
| 恶意网页（浏览器内） | 挡住（401/403） | 挡住（403） | 挡住（无 token） | 有效 |
| 局域网其它机器 | 挡住（403） | 取决于绑定地址 | 挡住（无 token） | 应只绑回环 |
| 同用户本地进程 | 不适用（可伪造/无浏览器标记） | 不适用 | 不挡（可读 token 文件） | **挡不住，也不打算挡** |
| 其它用户的本机进程 | 由文件系统权限决定 | 由文件系统权限决定 | 由文件系统权限决定 | 依赖 OS 账户隔离 |

**必须说清楚**：token 模式是提高门槛，不是沙箱。能读 `<dshHome>/skill-review/token` 的进程本来就能直接读会话日志。

## 4. 仓库卫生

- `.gitignore` 排除 `.tmp/`、`scan-result.json`、`tests/fixtures/scan-frozen.json`；后两者含真实 session id 与本机路径。
- e2e 只用 `tests/fixtures/corpus/` 的合成语料（`session-syn-0001..0004`，路径 `C:/proj/demoN`）。
- 提交前跑一次脱敏检索（模式在仓库文档里用运行时拼装，避免文档自己命中）：

```bash
PII="$(printf '\x78\x75\x73\x68\x65')|session-[0-9a-f]{8}|$(printf '\x44\x58\x77\x6f\x72\x6b')"
git grep -nE "$PII" -- . ':!tests/fixtures/scan-frozen.json'
```

期望：除合成语料外零命中。

## 5. 日志与错误

- API 错误只返回稳定的错误码与短消息，不回显文件绝对路径。
- 索引失败按会话记入 `unreadable` 计数，不影响其它会话。
- 服务端不记录请求正文；`logger` 只输出生命周期与错误级别信息。

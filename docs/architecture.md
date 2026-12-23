# 架构（v1.0.0 — 协议优先双层平台）

本文描述 v1.0.0 的**数据流、模块分层、存储与解码引擎、宿主集成与不可破不变量**。运行时行为以 `src/`（编译输出至 `lib/`）为准。

## 1. 五层数据流

```text
DSH 会话日志 (session.v4/v5.jsonl.zstd，只读)
        │
        ▼
[1. Adapter 层]  src/adapters/dsh/zstd.ts (RFC 8878 结构化帧扫描 + 单上下文流式解压)
                 src/adapters/dsh/worker-decode.ts (worker_threads 并行批解码)
        │        src/host/capture.ts (session/event 旁路追加 + 实时 SSE 回调)
        ▼
[2. Core 层]     src/schema/telemetry.ts (Open Skill Telemetry Schema v1，宿主无关)
                 src/core/{parse,catalog,instances,record,metrics,diff,prompts,report,views}.ts
        │
        ▼
[3. Storage 层]  src/storage/sqlite-store.ts (Node 24 原生 node:sqlite WAL + FTS5 + 256 LRU)
                 src/storage/indexer.ts (增量并行索引 + 原子事务提交 + 变更事件推送)
        │
        ▼
[4. Host 层]     src/host/{index,api,service,config,compat,registry,datadir}.ts
                 ├─ HTTP + SSE API (/api/dsh-skill-review/*，含 /compare /prompt /report /config /stream)
                 │  DSH 0.3 路由 auth=anonymous，handler 内仍在路由前执行 connection.admit() / Origin / Bearer 准入
                 ├─ Cordis Service (ctx.provide('skillReview', ...))
                 └─ 可选只读 Agent 工具 (skill_review_facts，默认关闭)
        │
        ▼
[5. 消费层]      ├─ src/client/ (DSH 三大原生表面：main 工作台 / 右侧栏伴随 Tab / 插件配置卡)
                 └─ src/cli/    (独立命令行 dsh-skill-review：scan / audit / compare / prompt)
```

## 2. 关键工程升级（0.3.0 → 1.0.0）

| 模块 | 0.3.0 旧实现 | 1.0.0 新架构 | 客观收益 |
| --- | --- | --- | --- |
| 帧解码 | `buf.indexOf(magic)` 切段 + 主线程同步解压 | RFC 8878 帧头/块头结构扫描 + 单上下文流式解压 + Worker 池 | 消除载荷撞魔数误切，支持尾帧恢复；835 份真日志冷索引约 **4.4s** |
| 索引存储 | 全量常驻 RAM + 单文件 `manifest.json` + 400 会话硬顶 | Node 24 原生 `node:sqlite`（WAL + FTS5 + `application_id`/`user_version`） | 零原生依赖，取消 400 上限，重启即就绪，`/overview` P50 **~1.3ms** |
| 前端工程 | 2,038 行手写 `React.createElement` + 内联 CSS | TypeScript + TSX + `esbuild` 预构建 + `@deepseek-ai/dsh-client-ui-primitives` + `--dsw-*` | 三大宿主原生表面、自动适配浅/深/皮肤、`⌘K`、虚拟滚动、全翻译时间线 |
| 开放生态 | `private: true` 私有单页面 | GitHub Release 预构建 `.tgz` + `dshmarket` + `./core` `./schema` + CLI + Cordis Service | 可被插件、Agent（可选）与 CI 共同消费，预留跨 Harness 适配器边界 |

## 3. 不可破的不变量

1. **会话日志只读**：采集只追加到 `<dataDir>/capture/`；`tests/guard-sessions.test.mjs` 写探针保证零写入 `~/.dsh`。
2. **曝光与加载分离**：`catalog`（目录注入）与 `load`（模型 `skill` 工具调用）始终分离。
3. **重发按目录哈希**：`catalogRevisions` 按相邻目录内容哈希变化统计，不按消息条数。
4. **失败只在带 `error` 时计数**：无结果事件计为未完成，不进失败率分母。
5. **比率带分子分母**：分母为 0 显式输出「不可获得 / Unavailable」。
6. **证据是稳定代码**：API 仅返回 `{ kind, source, reason, at }`，文案与着色只在客户端查表。
7. **事实核心零黑盒评分**：核心与对照视图绝不打分、不调用模型总结；外围诊断提示词与报告均为纯事实确定性输出。
8. **唯一指标公式**：`skillAggregates()` 与 `countInstances()` 是全部视图与 CLI 的唯一口径出口；未过滤查询直接复用已提交的 `manifest` 派生结果，保证总览、列表、详情与导出完全一致。
9. **Schema 升版即干净重建**：`INDEX_SCHEMA_VERSION` 写入 SQLite `PRAGMA user_version`（当前 = `6`），不匹配时自动清空派生表重建，不维护易出 bug 的双读迁移分支。

## 4. 数据目录布局

```text
<dshHome>/skill-review/
  index.sqlite          Node 24 原生 SQLite WAL 派生索引（含 FTS5）
  capture/<id>.jsonl    旁路采集摘要行（只追加）
  runtime-overrides.json 插件页设置卡保存的实时覆盖项
  token                 可选 256-bit Bearer token（0600）
```

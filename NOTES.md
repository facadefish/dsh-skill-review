# NOTES

状态（2026-12-02）：0.3.0 已合并；#15（userLoads 单口径 + AGENTS.md）与 #16（一概念一名、拆模块、删死重量、会话页证据回归）均已合入 `main`（`79a556b`）；`npm run test:ci` 132/132；`SCHEMA_VERSION = 4`；仓库 0 open PR / 0 open issue。接手审计七步已全部完成，第 7 步把 869 行施工计划归档到 `docs/archive/`、决策抽成 `docs/decisions/2026-11-25-observer-facts.md`。

下次：浏览器端六视图渲染仍未验证（需宿主登录态）；`kpis.catalogRevisions` 已在 API 暴露但总览页未渲染；`src/lib/views.js` 545 行，六个 `build*` 大函数待拆（审计 P5）；`NOTES.md` 只保留状态 / 下次 / 最后决定三段，历史增量看 `CHANGELOG.md` 与 git log。

最后决定：只做观察，不做评分/建议/AB/模型总结/自动决策；证据是稳定代码不是中文措辞，中文只在客户端查表；证据对象一律由接口给，客户端不重建任何事实；旧 schema 不迁移，直接全量重建；字段改名必须同时升 `SCHEMA_VERSION`，不做兼容读法（旧清单全量重建比维护两套读法便宜）；双版本线（`legacy/` 冻结 + `install/` 分发）整体删除——维护两份代码同时正确的成本高于「旧宿主请先升级」的收益；PII 三段一律不写回文档或 PR 描述。

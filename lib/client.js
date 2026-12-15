/* dsh-skill-review v1.1.0 | MIT | https://github.com/facadefish/dsh-skill-review#readme */
window.__ModuleLoader__.load({
  id: "dsh-skill-review",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf, __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: !0 });
}, __copyProps = (to, from, except, desc) => {
  if (from && typeof from == "object" || typeof from == "function")
    for (let key of __getOwnPropNames(from))
      !__hasOwnProp.call(to, key) && key !== except && __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: !0 }) : target,
  mod
)), __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: !0 }), mod);

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  __test__: () => __test__,
  apply: () => apply,
  default: () => index_default,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(index_exports);
var import_react17 = __toESM(require("react"), 1);

// src/client/api-client.ts
var import_react = require("react"), API_BASE = "/api/dsh-skill-review", TOKEN_STORAGE_KEY = "dsh_skill_review_api_token", memoryToken = null, tokenListeners = /* @__PURE__ */ new Set();
function getStoredToken() {
  if (memoryToken) return memoryToken;
  try {
    let val = typeof sessionStorage < "u" ? sessionStorage.getItem(TOKEN_STORAGE_KEY) : null;
    if (val && val.trim())
      return memoryToken = val.trim(), memoryToken;
  } catch {
  }
  return null;
}
function setStoredToken(token) {
  let clean = typeof token == "string" && token.trim().length > 0 ? token.trim() : null;
  memoryToken = clean;
  try {
    typeof sessionStorage < "u" && (clean ? sessionStorage.setItem(TOKEN_STORAGE_KEY, clean) : sessionStorage.removeItem(TOKEN_STORAGE_KEY));
  } catch {
  }
  for (let fn of [...tokenListeners])
    try {
      fn();
    } catch {
    }
}
function clearStoredToken() {
  setStoredToken(null);
}
function onTokenChange(fn) {
  return tokenListeners.add(fn), () => {
    tokenListeners.delete(fn);
  };
}
function authHeaders() {
  let token = getStoredToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}
function isAuthError(err) {
  let e = err;
  return e?.status === 401 || e?.code === "unauthorized";
}
async function apiGet(pathWithQuery) {
  let res = await fetch(`${API_BASE}${pathWithQuery}`, {
    method: "GET",
    headers: { accept: "application/json", ...authHeaders() },
    credentials: "same-origin"
  }), text = await res.text(), parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { error: { code: "bad_json", message: text.slice(0, 160) } };
  }
  if (!res.ok) {
    let err = new Error(parsed?.error?.message ?? `HTTP ${res.status}`);
    throw err.status = res.status, err.code = parsed?.error?.code ?? (res.status === 503 ? "indexing" : res.status === 401 ? "unauthorized" : "http_error"), err;
  }
  return parsed;
}
async function apiPost(routePath, body = {}) {
  let res = await fetch(`${API_BASE}${routePath}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...authHeaders() },
    credentials: "same-origin",
    body: JSON.stringify(body)
  }), text = typeof res.text == "function" ? await res.text() : "", parsed = {};
  if (text)
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {};
    }
  else typeof res.json == "function" && (parsed = await res.json().catch(() => ({})));
  if (!res.ok) {
    let err = new Error(parsed?.error?.message ?? `HTTP ${res.status}`);
    throw err.status = res.status, err.code = parsed?.error?.code ?? (res.status === 401 ? "unauthorized" : "http_error"), err;
  }
  return parsed;
}
async function apiDownload(pathWithQuery, filename) {
  let res = await fetch(`${API_BASE}${pathWithQuery}`, {
    method: "GET",
    headers: { ...authHeaders() },
    credentials: "same-origin"
  });
  if (!res.ok) {
    let err = new Error(`HTTP ${res.status}`);
    throw err.status = res.status, err.code = res.status === 401 ? "unauthorized" : "http_error", err;
  }
  let blob = await res.blob();
  if (typeof URL < "u" && typeof URL.createObjectURL == "function" && typeof document < "u") {
    let url = URL.createObjectURL(blob);
    try {
      let a = document.createElement("a");
      a.href = url, a.download = filename, a.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
    }
  }
}
function dispatchSseBlock(block, onUpdate) {
  let eventType = "message", dataLines = [];
  for (let rawLine of block.split(/\r?\n/))
    !rawLine || rawLine.startsWith(":") || (rawLine.startsWith("event:") ? eventType = rawLine.slice(6).trim() : rawLine.startsWith("data:") && dataLines.push(rawLine.slice(5).trim()));
  if (dataLines.length === 0 || eventType !== "indexed" && eventType !== "capture" && eventType !== "config") return;
  let payload = dataLines.join(`
`);
  try {
    onUpdate({ type: eventType, data: payload ? JSON.parse(payload) : null });
  } catch {
    onUpdate({ type: eventType, data: null });
  }
}
function useLiveStream(onUpdate, enabled = !0) {
  let [connected, setConnected] = (0, import_react.useState)(!1), [tokenRev, setTokenRev] = (0, import_react.useState)(0);
  return (0, import_react.useEffect)(() => onTokenChange(() => setTokenRev((v) => v + 1)), []), (0, import_react.useEffect)(() => {
    if (!enabled) {
      setConnected(!1);
      return;
    }
    let token = getStoredToken(), closed = !1;
    if (token) {
      if (typeof fetch != "function") return;
      let controller = typeof AbortController == "function" ? new AbortController() : null;
      return (async () => {
        try {
          let res = await fetch(`${API_BASE}/stream`, {
            method: "GET",
            headers: { accept: "text/event-stream", authorization: `Bearer ${token}` },
            credentials: "same-origin",
            signal: controller?.signal
          });
          if (!res.ok || !res.body || typeof res.body.getReader != "function") {
            closed || setConnected(!1);
            return;
          }
          closed || setConnected(!0);
          let reader = res.body.getReader(), decoder = new TextDecoder(), buffer = "";
          for (; !closed; ) {
            let { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: !0 });
            let sep = buffer.indexOf(`

`);
            for (; sep >= 0; ) {
              let block = buffer.slice(0, sep);
              buffer = buffer.slice(sep + 2), dispatchSseBlock(block, onUpdate), sep = buffer.indexOf(`

`);
            }
          }
        } catch {
        } finally {
          closed || setConnected(!1);
        }
      })(), () => {
        closed = !0, controller?.abort();
      };
    }
    if (typeof EventSource != "function") return;
    let es = new EventSource(`${API_BASE}/stream`);
    es.onopen = () => {
      closed || setConnected(!0);
    }, es.onerror = () => {
      closed || setConnected(!1);
    };
    let forward = (type) => (ev) => {
      try {
        onUpdate({ type, data: ev.data ? JSON.parse(ev.data) : null });
      } catch {
        onUpdate({ type, data: null });
      }
    };
    return es.addEventListener("indexed", forward("indexed")), es.addEventListener("capture", forward("capture")), es.addEventListener("config", forward("config")), () => {
      closed = !0, es.close();
    };
  }, [onUpdate, enabled, tokenRev]), { connected };
}
function parseHash(hash) {
  let clean = String(hash ?? "").replace(/^#\/?/, "").trim();
  if (!clean || clean === "overview") return { view: "overview" };
  let parts = clean.split("/").map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  return parts[0] === "skills" ? { view: "skills" } : parts[0] === "skill" && parts[1] ? { view: "skill", name: parts.slice(1).join("/") } : parts[0] === "sessions" ? { view: "sessions" } : parts[0] === "session" && parts[1] ? { view: "session", id: parts[1] } : parts[0] === "instance" && parts[1] && parts[2] ? { view: "instance", sessionId: parts[1], instanceId: parts[2] } : parts[0] === "compare" ? { view: "compare", skill: parts[1] || void 0 } : { view: "overview" };
}
function routeToHash(route) {
  return route.view === "overview" ? "#/overview" : route.view === "skills" ? "#/skills" : route.view === "skill" ? `#/skill/${encodeURIComponent(route.name)}` : route.view === "sessions" ? "#/sessions" : route.view === "session" ? `#/session/${encodeURIComponent(route.id)}` : route.view === "instance" ? `#/instance/${encodeURIComponent(route.sessionId)}/${encodeURIComponent(route.instanceId)}` : route.view === "compare" ? route.skill ? `#/compare/${encodeURIComponent(route.skill)}` : "#/compare" : "#/overview";
}

// src/client/i18n.ts
var DICT = {
  zh: {
    "nav.title": "\u6280\u80FD\u5BA1\u67E5",
    "app.title": "\u6280\u80FD\u4F7F\u7528\u4E8B\u5B9E\u53F0",
    "app.subtitle": "\u672C\u673A\u53EF\u4E0B\u94BB\u7684\u6280\u80FD\u9065\u6D4B\u4E0E\u786E\u5B9A\u6027\u5DE5\u4F5C\u6D41",
    "nav.overview": "\u603B\u89C8",
    "nav.skills": "\u6280\u80FD",
    "nav.sessions": "\u4F1A\u8BDD",
    "nav.compare": "\u5BF9\u7167",
    "action.refresh": "\u5237\u65B0\u7D22\u5F15",
    "action.fullRebuild": "\u5168\u91CF\u91CD\u5EFA",
    "action.reload": "\u91CD\u65B0\u8F7D\u5165",
    "action.exportJson": "\u5BFC\u51FA JSON",
    "action.exportMd": "\u5BFC\u51FA\u8131\u654F Markdown",
    "action.exportHtml": "\u5BFC\u51FA\u9759\u6001 HTML",
    "action.openSession": "\u5728\u539F\u4F1A\u8BDD\u4E2D\u6253\u5F00",
    "action.openSkillsManager": "\u5728 Skills Manager \u4E2D\u67E5\u770B",
    "action.settings": "\u8BBE\u7F6E",
    "action.back": "\u8FD4\u56DE",
    "action.search": "\u7B5B\u9009",
    "action.quickJump": "\u5FEB\u901F\u8DF3\u8F6C",
    "action.copyPrompt": "\u590D\u5236\u8BCA\u65AD\u63D0\u793A\u8BCD",
    "action.copied": "\u5DF2\u590D\u5236",
    "action.compareSkill": "\u7248\u672C\u5BF9\u7167",
    "action.allSkills": "\u5168\u90E8\u6280\u80FD \u2192",
    "action.allSessions": "\u5168\u90E8\u4F1A\u8BDD \u2192",
    "action.close": "\u5173\u95ED",
    "state.loading": "\u8BFB\u53D6\u4E2D\u2026",
    "state.empty": "\u8FD8\u6CA1\u6709\u4F1A\u8BDD\u6570\u636E\uFF0C\u70B9\u5237\u65B0\u5F00\u59CB\u7D22\u5F15",
    "state.emptyFilter": "\u6CA1\u6709\u7B26\u5408\u7B5B\u9009\u6761\u4EF6\u7684\u8BB0\u5F55",
    "state.error": "\u8BFB\u53D6\u5931\u8D25",
    "state.indexing": "\u6B63\u5728\u5EFA\u7ACB\u7D22\u5F15\u2026",
    "state.live": "\u5B9E\u65F6\u8FDE\u63A5",
    "state.offline": "\u79BB\u7EBF",
    "state.neverLoaded": "\u672A\u52A0\u8F7D\u8FC7",
    "state.sourceUnknown": "\u6765\u6E90\u672A\u8BB0\u5F55",
    "state.unnamedProject": "\u672A\u547D\u540D\u9879\u76EE",
    "state.searchPlaceholder": "\u641C\u7D22\u6807\u9898 / \u9879\u76EE / \u6280\u80FD / \u4F1A\u8BDD id",
    "state.skillSearchPlaceholder": "\u641C\u7D22\u6280\u80FD\u540D\u6216\u63CF\u8FF0\u2026",
    "state.unknownReason": "\u672A\u77E5\u539F\u56E0",
    "state.unavailable": "\u4E0D\u53EF\u83B7\u5F97",
    "state.captureWritten": "\u5DF2\u5199",
    "state.indexed": "\u5DF2\u7D22\u5F15",
    "state.exposedSessions": "\u4E2A\u4F1A\u8BDD\u66DD\u5149",
    "state.noSessionSelected": "\u6253\u5F00\u4EFB\u610F\u4F1A\u8BDD\u540E\uFF0C\u6B64\u5904\u663E\u793A\u5F53\u524D\u4F1A\u8BDD\u7684\u6280\u80FD\u66DD\u5149\u4E0E\u52A0\u8F7D\u4E8B\u5B9E\u3002",
    "label.sessions": "\u4F1A\u8BDD",
    "label.activeSessions": "\u542B\u6280\u80FD\u4F1A\u8BDD",
    "label.skills": "\u6280\u80FD",
    "label.loadedSkills": "\u89E6\u53D1\u8FC7\u7684\u6280\u80FD",
    "label.totalSkills": "\u51FA\u73B0\u8FC7\u7684\u5168\u90E8\u6280\u80FD",
    "label.loads": "\u6A21\u578B\u52A0\u8F7D",
    "label.userLoads": "\u663E\u5F0F\u8C03\u7528",
    "label.failures": "\u5931\u8D25",
    "label.duplicates": "\u91CD\u590D\u52A0\u8F7D",
    "label.catalogMessages": "\u76EE\u5F55\u6D88\u606F",
    "label.catalogRevisions": "\u76EE\u5F55\u7248\u672C",
    "label.catalogChars": "\u76EE\u5F55\u5B57\u7B26",
    "label.injectedChars": "\u6B63\u6587\u6CE8\u5165\u5B57\u7B26",
    "label.triggerRate": "\u76EE\u5F55\u89E6\u53D1\u7387",
    "label.failureRate": "\u5931\u8D25\u7387",
    "label.exposures": "\u66DD\u5149\u4F1A\u8BDD",
    "label.triggeredSessions": "\u89E6\u53D1\u4F1A\u8BDD",
    "label.triggeredAny": "\u89E6\u53D1\u4F1A\u8BDD\uFF08\u542B\u76EE\u5F55\u5916\uFF09",
    "label.triggeredInCatalog": "\u76EE\u5F55\u5185\u89E6\u53D1\u4F1A\u8BDD",
    "label.outsideCatalog": "\u76EE\u5F55\u5916\u52A0\u8F7D",
    "label.turns": "\u8F6E\u6B21",
    "label.turnsUnit": "\u8F6E",
    "label.lines": "\u884C",
    "label.session": "\u4F1A\u8BDD",
    "label.instance": "\u5B9E\u4F8B",
    "label.trigger": "\u89E6\u53D1\u65B9\u5F0F",
    "label.chars": "\u5B57\u7B26",
    "label.result": "\u7ED3\u679C",
    "label.item": "\u9879",
    "label.value": "\u503C",
    "label.name": "\u540D\u79F0",
    "label.charsAvg": "\u6CE8\u5165\u5B57\u7B26\u5747\u503C",
    "label.tokensAvg": "\u6CE8\u5165 token \u5747\u503C\uFF08\u4F30\u7B97\uFF09",
    "label.howNumbers": "\u8FD9\u4E00\u9875\u7684\u6570\u5B57\u600E\u4E48\u6765\u7684",
    "label.indexState": "\u7D22\u5F15\u4E0E\u5F15\u64CE\u72B6\u6001",
    "label.touchedOnly": "\u53EA\u770B\u52A0\u8F7D\u8FC7\u7684",
    "label.touchedSkillsOnly": "\u53EA\u770B\u52A0\u8F7D\u8FC7\u6280\u80FD\u7684",
    "label.excludeSubagents": "\u6392\u9664\u5B50\u4EE3\u7406",
    "label.allProjects": "\u5168\u90E8\u9879\u76EE",
    "label.allSources": "\u5168\u90E8\u6765\u6E90",
    "label.project": "\u9879\u76EE",
    "label.projects": "\u9879\u76EE\u5206\u5E03",
    "label.tier": "\u8BC1\u636E",
    "label.trend": "\u6309\u5468\u8D8B\u52BF",
    "label.sources": "\u6765\u6E90",
    "label.catalogStatus": "\u76EE\u5F55\u72B6\u6001",
    "label.capture": "\u91C7\u96C6\u8986\u76D6",
    "label.topSkills": "\u52A0\u8F7D\u6700\u591A\u7684\u6280\u80FD",
    "label.untriggered": "\u66DD\u5149\u4F46\u672A\u89E6\u53D1",
    "label.coParticipants": "\u540C\u4F1A\u8BDD\u5171\u540C\u52A0\u8F7D",
    "label.revisions": "\u76EE\u5F55\u63CF\u8FF0\u7248\u672C\u5386\u53F2",
    "label.failureReasons": "\u5931\u8D25\u539F\u56E0\u5206\u5E03",
    "label.timeline": "\u65F6\u95F4\u7EBF",
    "label.swimlane": "\u8F6E\u6B21\u4E0E\u6280\u80FD\u8F68\u9053",
    "label.instances": "\u4F7F\u7528\u5B9E\u4F8B",
    "label.blanks": "\u65E0\u6280\u80FD\u6D3B\u52A8\u8F6E\u6B21\u6BB5",
    "label.before": "\u524D\u4E00\u7A97\u53E3",
    "label.after": "\u540E\u4E00\u7A97\u53E3",
    "label.delta": "\u53D8\u5316\u91CF",
    "label.splitAt": "\u5207\u5206\u65E5\u671F",
    "label.catalogDiff": "\u76EE\u5F55\u63CF\u8FF0\u5DEE\u5F02",
    "label.storageEngine": "\u5B58\u50A8\u5F15\u64CE",
    "label.hostLine": "\u5BBF\u4E3B\u7248\u672C",
    "label.promptAudit": "\u8BCA\u65AD\u63D0\u793A\u8BCD",
    "prompt.untriggered": "\u672A\u89E6\u53D1\u6280\u80FD\u6392\u67E5",
    "prompt.failures": "\u5931\u8D25\u52A0\u8F7D\u6392\u67E5",
    "prompt.budget": "\u76EE\u5F55\u4E0E\u4F53\u79EF\u6838\u67E5",
    "catalog.in-catalog": "\u76EE\u5F55\u5185",
    "catalog.outside-catalog": "\u76EE\u5F55\u5916",
    "catalog.unobservable": "\u4E0D\u53EF\u89C2\u5BDF",
    "timeline.catalog": "\u76EE\u5F55",
    "timeline.load": "\u6A21\u578B\u52A0\u8F7D",
    "timeline.invoke": "\u7528\u6237\u8C03\u7528",
    "timeline.result": "\u52A0\u8F7D\u7ED3\u679C",
    "timeline.compact": "\u4E0A\u4E0B\u6587\u538B\u7F29",
    "timeline.files": "\u6587\u4EF6\u53D8\u5316",
    "evidence.kind.fact": "\u76F4\u63A5\u8BB0\u5F55",
    "evidence.kind.association": "\u5173\u8054\u884C\u4E3A",
    "evidence.kind.inference": "\u63A8\u5B9A",
    "evidence.kind.estimate": "\u4F30\u7B97",
    "evidence.kind.missing": "\u7F3A\u5931",
    "evidence.reason.not-captured": "\u5F53\u65F6\u672A\u91C7\u96C6",
    "evidence.reason.unobservable": "\u4E0D\u53EF\u89C2\u5BDF",
    "evidence.reason.unavailable": "\u4E0D\u53EF\u83B7\u5F97",
    "badge.model": "\u6A21\u578B\u8C03\u7528",
    "badge.user": "\u7528\u6237\u663E\u5F0F",
    "badge.ok": "\u6210\u529F",
    "badge.failure": "\u5931\u8D25",
    "badge.incomplete": "\u672A\u5B8C\u6210",
    "badge.duplicate": "\u91CD\u590D",
    "badge.subagent": "\u5B50\u4EE3\u7406",
    "badge.mainSession": "\u4E3B\u4F1A\u8BDD",
    "sidebar.title": "\u6280\u80FD\u5B9E\u65F6",
    "sidebar.guideDesc": "\u5B9E\u65F6\u67E5\u770B\u5F53\u524D\u4F1A\u8BDD\u7684\u6280\u80FD\u66DD\u5149\u3001\u52A0\u8F7D\u6B21\u6570\u3001\u5931\u8D25\u4E0E\u4F30\u7B97 token\u3002",
    "settings.capture": "\u65C1\u8DEF\u4E8B\u4EF6\u91C7\u96C6",
    "settings.autoRefresh": "\u81EA\u52A8\u589E\u91CF\u5237\u65B0",
    "settings.rightSidebar": "\u4F1A\u8BDD\u53F3\u4FA7\u680F\u4F34\u968F\u9762\u677F",
    "settings.agentTool": "\u5F00\u653E\u53EA\u8BFB Agent \u5DE5\u5177\uFF08skill_review_facts\uFF09",
    "settings.agentToolHint": "\u9ED8\u8BA4\u5173\u95ED\uFF1B\u5F00\u542F\u540E\u5141\u8BB8 Agent \u5728\u4F1A\u8BDD\u4E2D\u67E5\u8BE2\u672C\u673A\u6280\u80FD\u4F7F\u7528\u4E8B\u5B9E\uFF08\u53EA\u8BFB\uFF09\u3002",
    "settings.on": "\u5F00",
    "settings.off": "\u5173",
    "settings.saved": "\u5DF2\u4FDD\u5B58\u5E76\u5373\u65F6\u751F\u6548",
    "section.trigger": "\u89E6\u53D1",
    "section.load": "\u52A0\u8F7D",
    "section.moment": "\u5F53\u65F6",
    "section.impact": "\u540E\u7EED",
    "section.evidence": "\u8BC1\u636E\u94FE",
    "auth.requiredTitle": "\u5DF2\u5F00\u542F Bearer Token \u9274\u6743",
    "auth.requiredHint": "\u8BF7\u7C98\u8D34\u672C\u673A <dshHome>/skill-review/token\uFF08\u6216\u81EA\u5B9A\u4E49 http.token\uFF09\u4E2D\u7684\u4EE4\u724C\u4EE5\u89E3\u9501\u5F53\u524D\u6D4F\u89C8\u5668\u4F1A\u8BDD\u3002\u4EE4\u724C\u4EC5\u5B58\u653E\u5728 sessionStorage\uFF0C\u4E0D\u4F1A\u5199\u5165 URL\u3002",
    "auth.placeholder": "\u7C98\u8D34 Bearer Token\u2026",
    "auth.unlock": "\u89E3\u9501",
    "auth.clear": "\u6E05\u9664\u4EE4\u724C",
    "auth.invalid": "\u4EE4\u724C\u65E0\u6548\u6216\u672A\u6388\u6743\uFF08401\uFF09\uFF0C\u8BF7\u6838\u5BF9\u540E\u91CD\u8BD5\u3002",
    "palette.placeholder": "\u8F93\u5165\u6280\u80FD\u540D\u3001\u4F1A\u8BDD\u6807\u9898\u6216\u547D\u4EE4\uFF08Esc \u5173\u95ED\uFF09\u2026",
    "palette.views": "\u89C6\u56FE",
    "palette.actions": "\u64CD\u4F5C",
    "palette.skills": "\u6280\u80FD",
    "palette.sessions": "\u4F1A\u8BDD"
  },
  en: {
    "nav.title": "Skill Review",
    "app.title": "Skill Telemetry Workbench",
    "app.subtitle": "Local drill-down skill facts & deterministic workflows",
    "nav.overview": "Overview",
    "nav.skills": "Skills",
    "nav.sessions": "Sessions",
    "nav.compare": "Compare",
    "action.refresh": "Refresh Index",
    "action.fullRebuild": "Full Rebuild",
    "action.reload": "Reload",
    "action.exportJson": "Export JSON",
    "action.exportMd": "Export Redacted MD",
    "action.exportHtml": "Export Static HTML",
    "action.openSession": "Open Original Session",
    "action.openSkillsManager": "Open in Skills Manager",
    "action.settings": "Settings",
    "action.back": "Back",
    "action.search": "Filter",
    "action.quickJump": "Quick Jump",
    "action.copyPrompt": "Copy Diagnostic Prompt",
    "action.copied": "Copied",
    "action.compareSkill": "Compare Revisions",
    "action.allSkills": "All skills \u2192",
    "action.allSessions": "All sessions \u2192",
    "action.close": "Close",
    "state.loading": "Loading\u2026",
    "state.empty": "No indexed sessions yet. Click Refresh Index to scan.",
    "state.emptyFilter": "No matching records for current filter.",
    "state.error": "Failed to load",
    "state.indexing": "Building index\u2026",
    "state.live": "Live",
    "state.offline": "Offline",
    "state.neverLoaded": "Never loaded",
    "state.sourceUnknown": "Source unrecorded",
    "state.unnamedProject": "Unnamed project",
    "state.searchPlaceholder": "Search title, project, skill, or session id",
    "state.skillSearchPlaceholder": "Filter skill name or description\u2026",
    "state.unknownReason": "Unknown reason",
    "state.unavailable": "Unavailable",
    "state.captureWritten": "Captured",
    "state.indexed": "Indexed",
    "state.exposedSessions": "exposed sessions",
    "state.noSessionSelected": "Open any session to inspect its live skill catalog exposures and loads.",
    "label.sessions": "Sessions",
    "label.activeSessions": "Active Sessions",
    "label.skills": "Skills",
    "label.loadedSkills": "Loaded Skills",
    "label.totalSkills": "All Seen Skills",
    "label.loads": "Model Loads",
    "label.userLoads": "Explicit Calls",
    "label.failures": "Failures",
    "label.duplicates": "Duplicates",
    "label.catalogMessages": "Catalog Events",
    "label.catalogRevisions": "Catalog Revisions",
    "label.catalogChars": "Catalog Chars",
    "label.injectedChars": "Injected Chars",
    "label.triggerRate": "Trigger Rate",
    "label.failureRate": "Failure Rate",
    "label.exposures": "Exposed Sessions",
    "label.triggeredSessions": "Triggered Sessions",
    "label.triggeredAny": "Triggered (incl. outside catalog)",
    "label.triggeredInCatalog": "In-Catalog Triggered",
    "label.outsideCatalog": "Outside-Catalog Loads",
    "label.turns": "Turns",
    "label.turnsUnit": "turns",
    "label.lines": "lines",
    "label.session": "Session",
    "label.instance": "Instance",
    "label.trigger": "Trigger",
    "label.chars": "Chars",
    "label.result": "Result",
    "label.item": "Item",
    "label.value": "Value",
    "label.name": "Name",
    "label.charsAvg": "Avg Injected Chars",
    "label.tokensAvg": "Avg Injected Tokens (est.)",
    "label.howNumbers": "Definitions & Evidence",
    "label.indexState": "Index & Engine Status",
    "label.touchedOnly": "Loaded only",
    "label.touchedSkillsOnly": "Sessions with skill loads",
    "label.excludeSubagents": "Exclude subagents",
    "label.allProjects": "All projects",
    "label.allSources": "All sources",
    "label.project": "Project",
    "label.projects": "Projects",
    "label.tier": "Evidence",
    "label.trend": "Weekly Trend",
    "label.sources": "Sources",
    "label.catalogStatus": "Catalog Status",
    "label.capture": "Capture Coverage",
    "label.topSkills": "Most Loaded Skills",
    "label.untriggered": "Exposed, Never Triggered",
    "label.coParticipants": "Co-loaded Skills",
    "label.revisions": "Catalog Description Revisions",
    "label.failureReasons": "Failure Reasons",
    "label.timeline": "Timeline",
    "label.swimlane": "Turn & Skill Swimlane",
    "label.instances": "Usage Instances",
    "label.blanks": "Inactive Turn Ranges",
    "label.before": "Before Window",
    "label.after": "After Window",
    "label.delta": "Delta",
    "label.splitAt": "Split Date",
    "label.catalogDiff": "Catalog Description Diff",
    "label.storageEngine": "Storage Engine",
    "label.hostLine": "Host Release",
    "label.promptAudit": "Diagnostic Prompts",
    "prompt.untriggered": "Untriggered Audit",
    "prompt.failures": "Failure Audit",
    "prompt.budget": "Catalog Budget Audit",
    "catalog.in-catalog": "In Catalog",
    "catalog.outside-catalog": "Outside Catalog",
    "catalog.unobservable": "Unobservable",
    "timeline.catalog": "Catalog",
    "timeline.load": "Model Load",
    "timeline.invoke": "User Call",
    "timeline.result": "Result",
    "timeline.compact": "Compaction",
    "timeline.files": "Files",
    "evidence.kind.fact": "Direct Fact",
    "evidence.kind.association": "Associated",
    "evidence.kind.inference": "Inferred",
    "evidence.kind.estimate": "Estimated",
    "evidence.kind.missing": "Missing",
    "evidence.reason.not-captured": "Not Captured",
    "evidence.reason.unobservable": "Unobservable",
    "evidence.reason.unavailable": "Unavailable",
    "badge.model": "Model",
    "badge.user": "Explicit",
    "badge.ok": "OK",
    "badge.failure": "Failed",
    "badge.incomplete": "Incomplete",
    "badge.duplicate": "Duplicate",
    "badge.subagent": "Subagent",
    "badge.mainSession": "Main",
    "sidebar.title": "Skill Live",
    "sidebar.guideDesc": "Inspect live skill exposures, loads, failures and estimated tokens in the active session.",
    "settings.capture": "Sidecar Event Capture",
    "settings.autoRefresh": "Auto Incremental Refresh",
    "settings.rightSidebar": "Right Sidebar Companion Tab",
    "settings.agentTool": "Read-only Agent Tool (skill_review_facts)",
    "settings.agentToolHint": "Off by default. Lets the Agent query local skill telemetry facts in read-only mode.",
    "settings.on": "On",
    "settings.off": "Off",
    "settings.saved": "Saved and applied live",
    "section.trigger": "Trigger",
    "section.load": "Load",
    "section.moment": "Context",
    "section.impact": "Aftermath",
    "section.evidence": "Evidence Chain",
    "auth.requiredTitle": "Bearer Token Required",
    "auth.requiredHint": "Paste the token from <dshHome>/skill-review/token (or your configured http.token) to unlock this browser session. Stored in sessionStorage only, never in URLs.",
    "auth.placeholder": "Paste Bearer token\u2026",
    "auth.unlock": "Unlock",
    "auth.clear": "Clear Token",
    "auth.invalid": "Invalid or unauthorized token (401). Check the token and try again.",
    "palette.placeholder": "Jump to skill, session, view, or command (Esc to close)\u2026",
    "palette.views": "Views",
    "palette.actions": "Actions",
    "palette.skills": "Skills",
    "palette.sessions": "Sessions"
  }
};
function detectLang(localeRuntime) {
  try {
    let fromGetLocale = typeof localeRuntime?.getLocale == "function" ? localeRuntime.getLocale() : null, fromGetSnapshot = typeof localeRuntime?.getSnapshot == "function" ? localeRuntime.getSnapshot() : null, raw = typeof fromGetLocale == "string" ? fromGetLocale : typeof fromGetLocale?.active == "string" ? fromGetLocale.active : typeof fromGetSnapshot?.active == "string" ? fromGetSnapshot.active : typeof localeRuntime?.active == "string" ? localeRuntime.active : typeof navigator < "u" ? navigator.language : "zh";
    return String(raw ?? "zh").toLowerCase().startsWith("en") ? "en" : "zh";
  } catch {
    return "zh";
  }
}
function createTranslator(lang) {
  let table = DICT[lang] ?? DICT.zh;
  return (key) => table[key] ?? DICT.zh[key] ?? key;
}

// src/client/styles.ts
var PRECISION_CSS = `
.dsr-root {
  --dsr-bg: var(--dsw-alias-bg-base, #ffffff);
  --dsr-surface: var(--dsw-alias-bg-layer-1, var(--dsw-alias-card-fill, #f8f9fb));
  --dsr-surface-2: var(--dsw-alias-bg-layer-2, #f1f3f7);
  --dsr-surface-hover: var(--dsw-alias-card-fill-hover, var(--dsw-alias-bg-layer-2, #eef1f6));
  --dsr-border: var(--dsw-alias-border-l2, rgba(127, 136, 154, 0.22));
  --dsr-border-strong: var(--dsw-alias-border-l3, rgba(127, 136, 154, 0.36));
  --dsr-text: var(--dsw-alias-label-primary, inherit);
  --dsr-text-2: var(--dsw-alias-label-secondary, rgba(127, 136, 154, 0.9));
  --dsr-text-3: var(--dsw-alias-label-tertiary, rgba(127, 136, 154, 0.72));
  --dsr-brand: var(--dsw-alias-brand-primary, #3b82f6);
  --dsr-brand-soft: color-mix(in srgb, var(--dsr-brand) 12%, transparent);
  --dsr-ok: var(--dsw-alias-state-success-primary, #16a34a);
  --dsr-ok-soft: color-mix(in srgb, var(--dsr-ok) 12%, transparent);
  --dsr-warn: var(--dsw-alias-state-warn-primary, #d97706);
  --dsr-warn-soft: color-mix(in srgb, var(--dsr-warn) 13%, transparent);
  --dsr-danger: var(--dsw-alias-state-error-primary, #dc2626);
  --dsr-danger-soft: color-mix(in srgb, var(--dsr-danger) 12%, transparent);
  --dsr-info: var(--dsw-alias-state-business-primary, #7c3aed);
  --dsr-info-soft: color-mix(in srgb, var(--dsr-info) 12%, transparent);
  --dsr-radius-sm: 6px;
  --dsr-radius: 10px;
  --dsr-radius-lg: 12px;
  --dsr-mono: ui-monospace, "JetBrains Mono", SFMono-Regular, Menlo, Consolas, monospace;
  --dsr-sans: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "PingFang SC", sans-serif);

  container-type: inline-size;
  font-family: var(--dsr-sans);
  color: var(--dsr-text);
  background: var(--dsr-bg);
  min-height: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  font-size: 13px;
  line-height: 1.48;
  box-sizing: border-box;
}
.dsr-root *, .dsr-root *::before, .dsr-root *::after { box-sizing: border-box; }

/* Top Precision Header */
.dsr-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--dsr-border);
  background: var(--dsr-bg);
  flex-shrink: 0;
  flex-wrap: wrap;
}
.dsr-brand-group { display: flex; align-items: center; gap: 14px; min-width: 0; }
.dsr-title-wrap { display: flex; align-items: baseline; gap: 8px; }
.dsr-title { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -0.015em; }
.dsr-version { font-family: var(--dsr-mono); font-size: 11px; color: var(--dsr-text-3); }

/* Segmented Nav */
.dsr-nav {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 8px;
  background: var(--dsr-surface);
  border: 1px solid var(--dsr-border);
}
.dsr-nav-item {
  border: none;
  background: transparent;
  color: var(--dsr-text-2);
  font-size: 12.5px;
  font-weight: 500;
  padding: 4px 11px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}
.dsr-nav-item:hover { color: var(--dsr-text); background: var(--dsr-surface-hover); }
.dsr-nav-item.is-active {
  background: var(--dsr-bg);
  color: var(--dsr-text);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.dsr-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* Live Pill */
.dsr-live-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--dsr-text-2);
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--dsr-surface);
  border: 1px solid var(--dsr-border);
}
.dsr-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--dsr-text-3); }
.dsr-dot.is-live { background: var(--dsr-ok); }
.dsr-dot.is-busy { background: var(--dsr-warn); }

/* Scrollable Workspace Body */
.dsr-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 20px 24px 48px;
}
.dsr-container { max-width: 1360px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }

/* Buttons & Inputs */
.dsr-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: var(--dsr-radius-sm);
  border: 1px solid var(--dsr-border);
  background: var(--dsr-surface);
  color: var(--dsr-text);
  font-size: 12.5px;
  font-weight: 500;
  padding: 5px 10px;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease;
  white-space: nowrap;
}
.dsr-btn:hover:not(:disabled) { background: var(--dsr-surface-hover); border-color: var(--dsr-border-strong); }
.dsr-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.dsr-btn-primary {
  background: var(--dsr-brand);
  border-color: var(--dsr-brand);
  color: #ffffff;
}
.dsr-btn-primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--dsr-brand); }
.dsr-btn-ghost { background: transparent; border-color: transparent; color: var(--dsr-text-2); }
.dsr-btn-ghost:hover:not(:disabled) { background: var(--dsr-surface); color: var(--dsr-text); }

.dsr-input, .dsr-select {
  height: 30px;
  border-radius: var(--dsr-radius-sm);
  border: 1px solid var(--dsr-border);
  background: var(--dsr-bg);
  color: var(--dsr-text);
  padding: 0 10px;
  font-size: 12.5px;
  outline: none;
}
.dsr-input:focus, .dsr-select:focus { border-color: var(--dsr-brand); }

.dsr-kbd {
  font-family: var(--dsr-mono);
  font-size: 10.5px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--dsr-border);
  color: var(--dsr-text-3);
  background: var(--dsr-bg);
}

/* KPI Grid */
.dsr-kpi-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
}
.dsr-kpi {
  background: var(--dsr-surface);
  border: 1px solid var(--dsr-border);
  border-radius: var(--dsr-radius);
  padding: 13px 15px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dsr-kpi-label { font-size: 11.5px; color: var(--dsr-text-2); display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.dsr-kpi-val {
  font-size: 23px;
  font-weight: 650;
  font-family: var(--dsr-mono);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}
.dsr-kpi-sub { font-size: 11.5px; color: var(--dsr-text-3); font-variant-numeric: tabular-nums; }

/* Cards & Grid */
.dsr-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.dsr-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.dsr-card {
  background: var(--dsr-surface);
  border: 1px solid var(--dsr-border);
  border-radius: var(--dsr-radius-lg);
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.dsr-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.dsr-card-title { margin: 0; font-size: 13.5px; font-weight: 600; letter-spacing: -0.01em; }
.dsr-muted { color: var(--dsr-text-2); font-size: 12px; margin: 0; }

/* Tags & Evidence */
.dsr-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1.5px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 550;
  white-space: nowrap;
  border: 1px solid transparent;
}
.dsr-tag-neutral { background: var(--dsr-surface-2); color: var(--dsr-text-2); border-color: var(--dsr-border); }
.dsr-tag-brand { background: var(--dsr-brand-soft); color: var(--dsr-brand); }
.dsr-tag-success { background: var(--dsr-ok-soft); color: var(--dsr-ok); }
.dsr-tag-warn { background: var(--dsr-warn-soft); color: var(--dsr-warn); }
.dsr-tag-danger { background: var(--dsr-danger-soft); color: var(--dsr-danger); }
.dsr-tag-info { background: var(--dsr-info-soft); color: var(--dsr-info); }

.dsr-evidence {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 550;
  border: 1px solid var(--dsr-border);
  color: var(--dsr-text-2);
  background: var(--dsr-bg);
}
.dsr-evidence[data-kind="fact"] { color: var(--dsr-ok); border-color: color-mix(in srgb, var(--dsr-ok) 35%, transparent); background: var(--dsr-ok-soft); }
.dsr-evidence[data-kind="association"] { color: var(--dsr-brand); border-color: color-mix(in srgb, var(--dsr-brand) 35%, transparent); background: var(--dsr-brand-soft); }
.dsr-evidence[data-kind="inference"] { color: var(--dsr-warn); border-color: color-mix(in srgb, var(--dsr-warn) 35%, transparent); background: var(--dsr-warn-soft); }
.dsr-evidence[data-kind="estimate"] { color: var(--dsr-info); border-color: color-mix(in srgb, var(--dsr-info) 35%, transparent); background: var(--dsr-info-soft); }
.dsr-evidence[data-kind="missing"] { color: var(--dsr-text-3); background: var(--dsr-surface-2); }

/* Tables */
.dsr-table-wrap { overflow-x: auto; width: 100%; }
.dsr-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.dsr-table th {
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--dsr-text-3);
  padding: 8px 10px;
  border-bottom: 1px solid var(--dsr-border);
  white-space: nowrap;
}
.dsr-table td {
  padding: 9px 10px;
  border-bottom: 1px solid var(--dsr-border);
  vertical-align: middle;
}
.dsr-table tr:last-child td { border-bottom: none; }
.dsr-table tbody tr:hover { background: var(--dsr-surface-hover); }
.dsr-num { text-align: right; font-family: var(--dsr-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsr-link {
  background: none;
  border: none;
  padding: 0;
  color: var(--dsr-brand);
  font-weight: 550;
  cursor: pointer;
  text-align: left;
  font-size: inherit;
}
.dsr-link:hover { text-decoration: underline; }
.dsr-mono { font-family: var(--dsr-mono); font-size: 12px; }

/* Toolbar & Filter Pills */
.dsr-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.dsr-check-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--dsr-border);
  background: var(--dsr-surface);
  cursor: pointer;
  user-select: none;
}

/* Progress / Rate Bar */
.dsr-meter {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 110px;
}
.dsr-meter-track {
  width: 56px;
  height: 6px;
  border-radius: 999px;
  background: var(--dsr-surface-2);
  overflow: hidden;
  flex-shrink: 0;
}
.dsr-meter-fill { height: 100%; border-radius: 999px; background: var(--dsr-brand); }
.dsr-meter-fill.is-danger { background: var(--dsr-danger); }
.dsr-meter-fill.is-ok { background: var(--dsr-ok); }

/* Notice / Banner */
.dsr-banner {
  padding: 10px 14px;
  border-radius: var(--dsr-radius);
  border: 1px solid color-mix(in srgb, var(--dsr-warn) 35%, transparent);
  background: var(--dsr-warn-soft);
  color: var(--dsr-text);
  font-size: 12.5px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

/* Timeline & Swimlane */
.dsr-timeline { display: flex; flex-direction: column; gap: 6px; }
.dsr-tl-row {
  display: grid;
  grid-template-columns: 62px 88px 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  border-radius: var(--dsr-radius-sm);
  background: var(--dsr-bg);
  border: 1px solid var(--dsr-border);
}

/* Diff Block */
.dsr-diff-box {
  font-family: var(--dsr-mono);
  font-size: 11.5px;
  border: 1px solid var(--dsr-border);
  border-radius: var(--dsr-radius-sm);
  overflow: hidden;
}
.dsr-diff-del { background: var(--dsr-danger-soft); padding: 6px 10px; border-bottom: 1px solid var(--dsr-border); white-space: pre-wrap; word-break: break-word; }
.dsr-diff-add { background: var(--dsr-ok-soft); padding: 6px 10px; white-space: pre-wrap; word-break: break-word; }

/* Switch */
.dsr-switch {
  width: 36px;
  height: 20px;
  border-radius: 999px;
  border: 1px solid var(--dsr-border-strong);
  background: var(--dsr-surface-2);
  padding: 2px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  transition: background 140ms ease;
}
.dsr-switch.is-on { background: var(--dsr-brand); border-color: var(--dsr-brand); justify-content: flex-end; }
.dsr-switch-thumb { width: 14px; height: 14px; border-radius: 50%; background: #ffffff; box-shadow: 0 1px 2px rgba(0,0,0,0.2); }

/* Modal & Command Palette */
.dsr-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(10, 14, 22, 0.48);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 10vh;
  z-index: 9999;
}
.dsr-modal {
  width: min(620px, 92vw);
  max-height: 76vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--dsr-bg);
  border: 1px solid var(--dsr-border-strong);
  border-radius: var(--dsr-radius-lg);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.28);
}
.dsr-modal-head { padding: 14px 16px; border-bottom: 1px solid var(--dsr-border); display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.dsr-modal-body { padding: 14px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.dsr-palette-item {
  width: 100%;
  text-align: left;
  border: none;
  background: transparent;
  color: var(--dsr-text);
  padding: 8px 10px;
  border-radius: var(--dsr-radius-sm);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
.dsr-palette-item:hover { background: var(--dsr-surface-hover); }

/* Right Sidebar Companion & Session Panel Card */
.dsr-sidebar {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 12.5px;
  color: var(--dsr-text);
}
.dsr-sidebar-kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.dsr-mini-kpi { padding: 8px 10px; border-radius: var(--dsr-radius-sm); background: var(--dsr-surface); border: 1px solid var(--dsr-border); }
.dsr-mini-kpi .v { font-family: var(--dsr-mono); font-size: 16px; font-weight: 650; }
.dsr-mini-kpi .k { font-size: 11px; color: var(--dsr-text-2); }

/* Config Row */
.dsr-config-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  padding: 10px 0;
  border-bottom: 1px solid var(--dsr-border);
}
.dsr-config-row:last-child { border-bottom: none; }

/* Responsive Container Queries */
@container (max-width: 1080px) {
  .dsr-kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .dsr-grid-2, .dsr-grid-3 { grid-template-columns: 1fr; }
}
@container (max-width: 640px) {
  .dsr-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsr-body { padding: 14px 12px 32px; }
  .dsr-tl-row { grid-template-columns: 50px 76px 1fr; }
}

@media (prefers-reduced-motion: reduce) {
  .dsr-root * { transition: none !important; scroll-behavior: auto !important; }
}
`;

// src/client/surfaces/MainWorkspace.tsx
var import_react15 = __toESM(require("react"), 1);

// src/client/components/CommandPalette.tsx
var import_react3 = __toESM(require("react"), 1);

// src/client/primitives.ts
var import_react2 = __toESM(require("react"), 1);
function loadHostPrimitives() {
  try {
    return require("@deepseek-ai/dsh-client-ui-primitives");
  } catch {
    return null;
  }
}
var HOST = loadHostPrimitives();
function NativeButton(props) {
  let { children, onClick, variant = "secondary", size = "sm", disabled, title, className = "", type = "button" } = props;
  if (HOST?.Button) {
    let mapped = variant === "primary" ? "primary" : variant === "ghost" ? "ghost" : "secondary";
    return import_react2.default.createElement(
      HOST.Button,
      { onClick, variant: mapped, disabled, title, className: `dsr-btn dsr-btn-${variant} dsr-btn-${size} ${className}`.trim(), type },
      children
    );
  }
  return import_react2.default.createElement(
    "button",
    {
      type,
      onClick,
      disabled,
      title,
      className: `dsr-btn dsr-btn-${variant} dsr-btn-${size} ${className}`.trim()
    },
    children
  );
}
function NativeInput(props) {
  let { value, onChange, placeholder, className = "", type = "text", autoFocus, ariaLabel } = props;
  return import_react2.default.createElement("input", {
    type,
    value,
    autoFocus,
    placeholder,
    "aria-label": ariaLabel ?? placeholder,
    className: `dsr-input ${className}`.trim(),
    onChange: (e) => onChange(e?.target?.value ?? "")
  });
}
function NativeSwitch(props) {
  let { checked, onChange, label, disabled } = props;
  return HOST?.Switch ? import_react2.default.createElement(HOST.Switch, {
    checked,
    onCheckedChange: onChange,
    onChange: (v) => onChange(typeof v == "boolean" ? v : !!v?.target?.checked),
    disabled,
    "aria-label": label
  }) : import_react2.default.createElement(
    "button",
    {
      type: "button",
      role: "switch",
      "aria-checked": checked,
      "aria-label": label,
      disabled,
      className: `dsr-switch ${checked ? "is-on" : ""}`,
      onClick: () => !disabled && onChange(!checked)
    },
    import_react2.default.createElement("span", { className: "dsr-switch-thumb" })
  );
}
function NativeTag(props) {
  let { children, tone = "neutral", title, className = "" } = props;
  return import_react2.default.createElement(
    "span",
    { className: `dsr-tag dsr-tag-${tone} ${className}`.trim(), title },
    children
  );
}
function copyToClipboard(text) {
  return typeof HOST?.writeClipboard == "function" ? Promise.resolve(HOST.writeClipboard(text)).then(() => !0).catch(() => !1) : typeof navigator < "u" && navigator.clipboard?.writeText ? navigator.clipboard.writeText(text).then(() => !0).catch(() => !1) : Promise.resolve(!1);
}

// src/client/components/CommandPalette.tsx
function CommandPalette(props) {
  let { open, onClose, onNavigate, onRefresh, skills, sessions, t } = props, [query, setQuery] = (0, import_react3.useState)(""), items = (0, import_react3.useMemo)(() => {
    let base = [
      { id: "v-ov", group: t("palette.views"), label: t("nav.overview"), run: () => onNavigate({ view: "overview" }) },
      { id: "v-sk", group: t("palette.views"), label: t("nav.skills"), run: () => onNavigate({ view: "skills" }) },
      { id: "v-se", group: t("palette.views"), label: t("nav.sessions"), run: () => onNavigate({ view: "sessions" }) },
      { id: "v-cp", group: t("palette.views"), label: t("nav.compare"), run: () => onNavigate({ view: "compare" }) },
      { id: "a-rf", group: t("palette.actions"), label: t("action.refresh"), run: onRefresh }
    ];
    for (let s of skills.slice(0, 80))
      base.push({
        id: `sk-${s.name}`,
        group: t("palette.skills"),
        label: s.name,
        meta: `${s.loads} / ${s.exposures}`,
        run: () => onNavigate({ view: "skill", name: s.name })
      });
    for (let sess of sessions.slice(0, 60))
      base.push({
        id: `se-${sess.id}`,
        group: t("palette.sessions"),
        label: sess.title,
        meta: sess.project,
        run: () => onNavigate({ view: "session", id: sess.id })
      });
    let q = query.trim().toLowerCase();
    return q ? base.filter((it) => `${it.label} ${it.meta ?? ""} ${it.group}`.toLowerCase().includes(q)).slice(0, 30) : base.slice(0, 24);
  }, [query, skills, sessions, onNavigate, onRefresh, t]);
  return open ? /* @__PURE__ */ import_react3.default.createElement(
    "div",
    {
      className: "dsr-backdrop",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": t("action.quickJump"),
      onClick: (e) => {
        e.target === e.currentTarget && onClose();
      }
    },
    /* @__PURE__ */ import_react3.default.createElement("div", { className: "dsr-modal", onKeyDown: (e) => e.key === "Escape" && onClose() }, /* @__PURE__ */ import_react3.default.createElement("div", { className: "dsr-modal-head" }, /* @__PURE__ */ import_react3.default.createElement(
      NativeInput,
      {
        value: query,
        onChange: setQuery,
        placeholder: t("palette.placeholder"),
        autoFocus: !0,
        className: "dsr-palette-input"
      }
    ), /* @__PURE__ */ import_react3.default.createElement("button", { type: "button", className: "dsr-btn dsr-btn-ghost", onClick: onClose }, "Esc")), /* @__PURE__ */ import_react3.default.createElement("div", { className: "dsr-modal-body" }, items.length === 0 ? /* @__PURE__ */ import_react3.default.createElement("p", { className: "dsr-muted" }, t("state.emptyFilter")) : items.map((item) => /* @__PURE__ */ import_react3.default.createElement(
      "button",
      {
        key: item.id,
        type: "button",
        className: "dsr-palette-item",
        onClick: () => {
          item.run(), onClose();
        }
      },
      /* @__PURE__ */ import_react3.default.createElement("span", null, /* @__PURE__ */ import_react3.default.createElement(NativeTag, { tone: "neutral" }, item.group), " ", /* @__PURE__ */ import_react3.default.createElement("span", null, item.label)),
      item.meta && /* @__PURE__ */ import_react3.default.createElement("span", { className: "dsr-mono dsr-muted" }, item.meta)
    ))))
  ) : null;
}

// src/client/views/OverviewView.tsx
var import_react6 = __toESM(require("react"), 1);

// src/client/components/Charts.tsx
var import_react5 = __toESM(require("react"), 1);

// src/client/components/Evidence.tsx
var import_react4 = __toESM(require("react"), 1);
function formatRatio(r, unavailableLabel) {
  if (!r || !Number.isFinite(r.denominator) || r.denominator <= 0) return unavailableLabel;
  let pct = Math.round(r.value * 100);
  return `${r.numerator}/${r.denominator} (${pct}%)`;
}
function formatNumber(v, unavailableLabel) {
  return typeof v != "number" || !Number.isFinite(v) ? unavailableLabel : v.toLocaleString();
}
function formatTimeShort(ts, unavailableLabel) {
  if (typeof ts != "number" || !Number.isFinite(ts)) return unavailableLabel;
  let d = new Date(ts);
  if (Number.isNaN(d.getTime())) return unavailableLabel;
  let m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0"), h = String(d.getHours()).padStart(2, "0"), min = String(d.getMinutes()).padStart(2, "0");
  return `${m}-${day} ${h}:${min}`;
}
function EvidenceBadge(props) {
  let { evidence, t } = props;
  if (!evidence) return null;
  let label = evidence.kind === "missing" && evidence.reason ? t(`evidence.reason.${evidence.reason}`) : t(`evidence.kind.${evidence.kind}`);
  return /* @__PURE__ */ import_react4.default.createElement(
    "span",
    {
      className: "dsr-evidence",
      "data-kind": evidence.kind,
      "data-source": evidence.source ?? void 0,
      "data-reason": evidence.reason ?? void 0,
      title: `${evidence.kind}${evidence.source ? `:${evidence.source}` : ""}${evidence.reason ? ` (${evidence.reason})` : ""}`
    },
    label
  );
}

// src/client/components/Charts.tsx
function RateMeter(props) {
  let { rate, unavailableLabel, tone = "brand" } = props;
  if (!rate || rate.denominator <= 0)
    return /* @__PURE__ */ import_react5.default.createElement("span", { className: "dsr-muted" }, unavailableLabel);
  let widthPct = Math.max(2, Math.min(100, Math.round(rate.value * 100)));
  return /* @__PURE__ */ import_react5.default.createElement("span", { className: "dsr-meter" }, /* @__PURE__ */ import_react5.default.createElement("span", { className: "dsr-meter-track" }, /* @__PURE__ */ import_react5.default.createElement(
    "span",
    {
      className: `dsr-meter-fill ${tone === "danger" ? "is-danger" : tone === "ok" ? "is-ok" : ""}`,
      style: { width: `${widthPct}%` }
    }
  )), /* @__PURE__ */ import_react5.default.createElement("span", { className: "dsr-mono" }, formatRatio(rate, unavailableLabel)));
}
function WeeklyTrendChart(props) {
  let { rows, t } = props, data = rows.slice(-16);
  if (data.length === 0)
    return /* @__PURE__ */ import_react5.default.createElement("p", { className: "dsr-muted" }, t("state.emptyFilter"));
  let maxVal = Math.max(1, ...data.map((r) => Math.max(r.loads, r.failures))), width = 640, height = 160, padL = 32, padR = 12, padT = 14, padB = 28, plotW = width - padL - padR, plotH = height - padT - padB, step = plotW / data.length, barW = Math.max(6, Math.min(26, step * 0.52));
  return /* @__PURE__ */ import_react5.default.createElement(
    "svg",
    {
      viewBox: `0 0 ${width} ${height}`,
      style: { width: "100%", height: 164, display: "block" },
      role: "img",
      "aria-label": t("label.trend")
    },
    [0, 0.5, 1].map((frac) => {
      let y = padT + plotH * (1 - frac), val = Math.round(maxVal * frac);
      return /* @__PURE__ */ import_react5.default.createElement("g", { key: frac }, /* @__PURE__ */ import_react5.default.createElement("line", { x1: padL, y1: y, x2: width - padR, y2: y, stroke: "var(--dsr-border)", strokeDasharray: "3 3" }), /* @__PURE__ */ import_react5.default.createElement("text", { x: padL - 6, y: y + 3.5, textAnchor: "end", fontSize: "10", fill: "var(--dsr-text-3)", fontFamily: "var(--dsr-mono)" }, val));
    }),
    data.map((row, idx) => {
      let cx = padL + step * idx + step / 2, loadH = row.loads / maxVal * plotH, failH = row.failures / maxVal * plotH, showLabel = data.length <= 8 || idx % Math.ceil(data.length / 8) === 0 || idx === data.length - 1;
      return /* @__PURE__ */ import_react5.default.createElement("g", { key: row.week }, /* @__PURE__ */ import_react5.default.createElement("title", null, `${row.week}: ${t("label.loads")} ${row.loads}, ${t("label.failures")} ${row.failures}`), /* @__PURE__ */ import_react5.default.createElement(
        "rect",
        {
          x: cx - barW / 2,
          y: padT + plotH - loadH,
          width: barW,
          height: Math.max(1, loadH),
          rx: 3,
          fill: "var(--dsr-brand)",
          opacity: 0.85
        }
      ), row.failures > 0 && /* @__PURE__ */ import_react5.default.createElement(
        "rect",
        {
          x: cx - barW / 2,
          y: padT + plotH - failH,
          width: barW,
          height: Math.max(2, failH),
          rx: 2,
          fill: "var(--dsr-danger)"
        }
      ), showLabel && /* @__PURE__ */ import_react5.default.createElement(
        "text",
        {
          x: cx,
          y: height - 8,
          textAnchor: "middle",
          fontSize: "10",
          fill: "var(--dsr-text-3)",
          fontFamily: "var(--dsr-mono)"
        },
        row.week.slice(5)
      ));
    })
  );
}
function SessionSwimlane(props) {
  let { catalogs, instances, compactions, onSelectInstance, t } = props, allSeqs = [
    ...catalogs.map((c) => c.seq),
    ...instances.map((i) => i.trigger.seq),
    ...compactions.map((c) => c.seq)
  ].filter(Number.isFinite);
  if (allSeqs.length === 0) return null;
  let minSeq = Math.min(...allSeqs), maxSeq = Math.max(minSeq + 1, ...allSeqs), width = 760, height = 104, padL = 88, padR = 20, xOf = (seq) => padL + (seq - minSeq) / (maxSeq - minSeq) * (width - padL - padR), tracks = [
    { label: t("timeline.catalog"), y: 24 },
    { label: t("timeline.load"), y: 54 },
    { label: t("timeline.compact"), y: 84 }
  ];
  return /* @__PURE__ */ import_react5.default.createElement(
    "svg",
    {
      viewBox: `0 0 ${width} ${height}`,
      style: { width: "100%", height: 108, display: "block" },
      role: "img",
      "aria-label": t("label.swimlane")
    },
    tracks.map((tr) => /* @__PURE__ */ import_react5.default.createElement("g", { key: tr.label }, /* @__PURE__ */ import_react5.default.createElement("text", { x: 8, y: tr.y + 4, fontSize: "11", fill: "var(--dsr-text-2)" }, tr.label), /* @__PURE__ */ import_react5.default.createElement("line", { x1: padL, y1: tr.y, x2: width - padR, y2: tr.y, stroke: "var(--dsr-border)" }))),
    catalogs.map((c, idx) => /* @__PURE__ */ import_react5.default.createElement("g", { key: `cat-${c.seq}-${idx}` }, /* @__PURE__ */ import_react5.default.createElement("title", null, `#${c.seq} ${t("timeline.catalog")} (${c.entries?.length ?? 0})`), /* @__PURE__ */ import_react5.default.createElement("rect", { x: xOf(c.seq) - 3, y: 16, width: 6, height: 16, rx: 2, fill: "var(--dsr-info)" }))),
    instances.map((inst) => {
      let fill = inst.load.ok === !1 ? "var(--dsr-danger)" : inst.trigger.kind === "user" ? "var(--dsr-warn)" : "var(--dsr-ok)";
      return /* @__PURE__ */ import_react5.default.createElement(
        "g",
        {
          key: inst.id,
          style: { cursor: onSelectInstance ? "pointer" : "default" },
          onClick: () => onSelectInstance?.(inst.id)
        },
        /* @__PURE__ */ import_react5.default.createElement("title", null, `#${inst.trigger.seq} ${inst.skill}`),
        /* @__PURE__ */ import_react5.default.createElement("circle", { cx: xOf(inst.trigger.seq), cy: 54, r: 5.5, fill, stroke: "var(--dsr-bg)", strokeWidth: 1.5 })
      );
    }),
    compactions.map((c, idx) => /* @__PURE__ */ import_react5.default.createElement("g", { key: `cmp-${c.seq}-${idx}` }, /* @__PURE__ */ import_react5.default.createElement("title", null, `#${c.seq} ${c.kind}`), /* @__PURE__ */ import_react5.default.createElement(
      "polygon",
      {
        points: `${xOf(c.seq)},77 ${xOf(c.seq) + 6},90 ${xOf(c.seq) - 6},90`,
        fill: "var(--dsr-warn)"
      }
    )))
  );
}

// src/client/views/OverviewView.tsx
function OverviewView(props) {
  let { data, project, excludeSubagents, onFilterChange, onNavigate, lang, t } = props, [copiedKind, setCopiedKind] = (0, import_react6.useState)(null), k = data?.kpis ?? {}, unavail = t("state.unavailable");
  async function handleCopyPrompt(kind) {
    try {
      let res = await apiGet(`/prompt?kind=${kind}&locale=${lang}`);
      await copyToClipboard(res.prompt), setCopiedKind(kind), setTimeout(() => setCopiedKind((prev) => prev === kind ? null : prev), 2e3);
    } catch {
    }
  }
  return /* @__PURE__ */ import_react6.default.createElement("section", { className: "dsr-view dsr-view-overview", style: { display: "flex", flexDirection: "column", gap: 16 } }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-toolbar", style: { justifyContent: "space-between" } }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react6.default.createElement(
    "select",
    {
      className: "dsr-select",
      "aria-label": t("label.project"),
      value: project,
      onChange: (e) => onFilterChange({ project: e.target.value })
    },
    /* @__PURE__ */ import_react6.default.createElement("option", { value: "" }, t("label.allProjects")),
    (data?.projects ?? []).map((p) => /* @__PURE__ */ import_react6.default.createElement("option", { key: p, value: p }, p))
  ), /* @__PURE__ */ import_react6.default.createElement("label", { className: "dsr-check-pill" }, /* @__PURE__ */ import_react6.default.createElement(
    "input",
    {
      type: "checkbox",
      checked: excludeSubagents,
      onChange: (e) => onFilterChange({ excludeSubagents: e.target.checked })
    }
  ), /* @__PURE__ */ import_react6.default.createElement("span", null, t("label.excludeSubagents")))), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react6.default.createElement(NativeButton, { size: "sm", onClick: () => void handleCopyPrompt("untriggered") }, copiedKind === "untriggered" ? t("action.copied") : `${t("action.copyPrompt")}: ${t("prompt.untriggered")}`), /* @__PURE__ */ import_react6.default.createElement(NativeButton, { size: "sm", onClick: () => void handleCopyPrompt("failures") }, copiedKind === "failures" ? t("action.copied") : `${t("action.copyPrompt")}: ${t("prompt.failures")}`), /* @__PURE__ */ import_react6.default.createElement(NativeButton, { size: "sm", onClick: () => void handleCopyPrompt("catalog-budget") }, copiedKind === "catalog-budget" ? t("action.copied") : `${t("action.copyPrompt")}: ${t("prompt.budget")}`))), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-grid" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-label" }, t("label.activeSessions")), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(k.sessionsWithSkillActivity, unavail)), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.sessions"), ": ", formatNumber(k.sessions, unavail))), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-label" }, t("label.loadedSkills")), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(k.skills, unavail)), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.totalSkills"), ": ", formatNumber(data?.totals?.skills, unavail), " \xB7 ", t("label.untriggered"), ": ", (data?.untriggered ?? []).length)), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-label" }, t("label.loads")), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(k.loads, unavail)), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.userLoads"), ": ", formatNumber(k.userLoads, unavail), " \xB7 ", t("label.duplicates"), ": ", formatNumber(k.duplicates, unavail))), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-label" }, t("label.triggerRate")), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-val", style: { fontSize: 18 } }, formatRatio(k.triggerRate, unavail)), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-sub" }, data?.labels?.triggerRate ?? "")), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-label" }, t("label.failureRate")), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-val", style: { fontSize: 18, color: (k.failures ?? 0) > 0 ? "var(--dsr-danger)" : void 0 } }, formatRatio(k.failureRate, unavail)), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-sub" }, data?.labels?.failureRate ?? "")), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-label" }, t("label.catalogChars")), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-val", style: { fontSize: 18 } }, formatNumber(k.catalogChars, unavail)), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.injectedChars"), ": ", formatNumber(data?.totals?.injectedChars, unavail)))), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react6.default.createElement("h3", { className: "dsr-card-title" }, t("label.trend")), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react6.default.createElement(NativeTag, { tone: "brand" }, t("label.loads")), /* @__PURE__ */ import_react6.default.createElement(NativeTag, { tone: "danger" }, t("label.failures")))), /* @__PURE__ */ import_react6.default.createElement(WeeklyTrendChart, { rows: data?.trend ?? [], t })), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-grid-2" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react6.default.createElement("h3", { className: "dsr-card-title" }, t("label.topSkills")), /* @__PURE__ */ import_react6.default.createElement("button", { type: "button", className: "dsr-link", onClick: () => onNavigate({ view: "skills" }) }, t("action.allSkills"))), (data?.topSkills ?? []).length === 0 ? /* @__PURE__ */ import_react6.default.createElement("p", { className: "dsr-muted" }, t("state.empty")) : /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-table-wrap" }, /* @__PURE__ */ import_react6.default.createElement("table", { className: "dsr-table" }, /* @__PURE__ */ import_react6.default.createElement("thead", null, /* @__PURE__ */ import_react6.default.createElement("tr", null, /* @__PURE__ */ import_react6.default.createElement("th", null, t("label.name")), /* @__PURE__ */ import_react6.default.createElement("th", { className: "dsr-num" }, t("label.loads")), /* @__PURE__ */ import_react6.default.createElement("th", null, t("label.triggerRate")), /* @__PURE__ */ import_react6.default.createElement("th", { className: "dsr-num" }, t("label.failures")))), /* @__PURE__ */ import_react6.default.createElement("tbody", null, (data?.topSkills ?? []).map((row) => /* @__PURE__ */ import_react6.default.createElement("tr", { key: row.name }, /* @__PURE__ */ import_react6.default.createElement("td", null, /* @__PURE__ */ import_react6.default.createElement("button", { type: "button", className: "dsr-link", onClick: () => onNavigate({ view: "skill", name: row.name }) }, row.name)), /* @__PURE__ */ import_react6.default.createElement("td", { className: "dsr-num" }, row.loads), /* @__PURE__ */ import_react6.default.createElement("td", null, /* @__PURE__ */ import_react6.default.createElement(RateMeter, { rate: row.triggerRate, unavailableLabel: unavail })), /* @__PURE__ */ import_react6.default.createElement("td", { className: "dsr-num" }, row.failures > 0 ? /* @__PURE__ */ import_react6.default.createElement(NativeTag, { tone: "danger" }, row.failures) : "0"))))))), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react6.default.createElement("h3", { className: "dsr-card-title" }, t("label.untriggered")), /* @__PURE__ */ import_react6.default.createElement(NativeTag, { tone: "warn" }, (data?.untriggered ?? []).length)), (data?.untriggered ?? []).length === 0 ? /* @__PURE__ */ import_react6.default.createElement("p", { className: "dsr-muted" }, t("state.emptyFilter")) : /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-table-wrap" }, /* @__PURE__ */ import_react6.default.createElement("table", { className: "dsr-table" }, /* @__PURE__ */ import_react6.default.createElement("thead", null, /* @__PURE__ */ import_react6.default.createElement("tr", null, /* @__PURE__ */ import_react6.default.createElement("th", null, t("label.name")), /* @__PURE__ */ import_react6.default.createElement("th", null, t("label.sources")), /* @__PURE__ */ import_react6.default.createElement("th", { className: "dsr-num" }, t("label.exposures")))), /* @__PURE__ */ import_react6.default.createElement("tbody", null, (data?.untriggered ?? []).slice(0, 12).map((row) => /* @__PURE__ */ import_react6.default.createElement("tr", { key: row.name }, /* @__PURE__ */ import_react6.default.createElement("td", null, /* @__PURE__ */ import_react6.default.createElement("button", { type: "button", className: "dsr-link", onClick: () => onNavigate({ view: "skill", name: row.name }) }, row.name), row.description && /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-muted", style: { maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, row.description)), /* @__PURE__ */ import_react6.default.createElement("td", null, /* @__PURE__ */ import_react6.default.createElement(NativeTag, { tone: "neutral" }, row.source ?? t("state.sourceUnknown"))), /* @__PURE__ */ import_react6.default.createElement("td", { className: "dsr-num" }, row.exposures)))))))), (data?.projectBreakdown ?? []).length > 0 && /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react6.default.createElement("h3", { className: "dsr-card-title" }, t("label.projects")), /* @__PURE__ */ import_react6.default.createElement(EvidenceBadge, { evidence: { kind: "fact", source: "log", reason: null, at: null }, t })), /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-grid-3" }, data.projectBreakdown.map((item) => /* @__PURE__ */ import_react6.default.createElement(
    "button",
    {
      key: item.project,
      type: "button",
      className: "dsr-kpi",
      style: { cursor: "pointer", textAlign: "left" },
      onClick: () => onFilterChange({ project: item.project === project ? "" : item.project })
    },
    /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-label" }, /* @__PURE__ */ import_react6.default.createElement("span", null, item.project), /* @__PURE__ */ import_react6.default.createElement(NativeTag, { tone: item.project === project ? "brand" : "neutral" }, item.sessions)),
    /* @__PURE__ */ import_react6.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.loads"), ": ", item.loads, " \xB7 ", t("label.failures"), ": ", item.failures)
  )))));
}

// src/client/views/SkillsView.tsx
var import_react7 = __toESM(require("react"), 1);
function SkillsView(props) {
  let { data, sort, onSortChange, onNavigate, t } = props, [query, setQuery] = (0, import_react7.useState)(""), [sourceFilter, setSourceFilter] = (0, import_react7.useState)(""), [touchedOnly, setTouchedOnly] = (0, import_react7.useState)(!1), unavail = t("state.unavailable"), allRows = data?.rows ?? [], sources = (0, import_react7.useMemo)(
    () => [...new Set(allRows.map((r) => r.source).filter(Boolean))].sort(),
    [allRows]
  ), filtered = (0, import_react7.useMemo)(() => {
    let q = query.trim().toLowerCase();
    return allRows.filter((row) => !(touchedOnly && (row.loads ?? 0) + (row.userLoads ?? 0) === 0 || sourceFilter && row.source !== sourceFilter || q && !`${row.name} ${row.description ?? ""} ${row.source ?? ""}`.toLowerCase().includes(q)));
  }, [allRows, query, sourceFilter, touchedOnly]);
  return /* @__PURE__ */ import_react7.default.createElement("section", { className: "dsr-view dsr-view-skills", style: { display: "flex", flexDirection: "column", gap: 14 } }, /* @__PURE__ */ import_react7.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react7.default.createElement(
    NativeInput,
    {
      value: query,
      onChange: setQuery,
      placeholder: t("state.skillSearchPlaceholder"),
      className: "dsr-search"
    }
  ), /* @__PURE__ */ import_react7.default.createElement(
    "select",
    {
      className: "dsr-select",
      "aria-label": t("label.sources"),
      value: sourceFilter,
      onChange: (e) => setSourceFilter(e.target.value)
    },
    /* @__PURE__ */ import_react7.default.createElement("option", { value: "" }, t("label.allSources")),
    sources.map((src) => /* @__PURE__ */ import_react7.default.createElement("option", { key: src, value: src }, src))
  ), /* @__PURE__ */ import_react7.default.createElement(
    "select",
    {
      className: "dsr-select",
      "aria-label": "sort",
      value: sort,
      onChange: (e) => onSortChange(e.target.value)
    },
    /* @__PURE__ */ import_react7.default.createElement("option", { value: "loads" }, t("label.loads")),
    /* @__PURE__ */ import_react7.default.createElement("option", { value: "exposures" }, t("label.exposures")),
    /* @__PURE__ */ import_react7.default.createElement("option", { value: "sessions" }, t("label.triggeredSessions")),
    /* @__PURE__ */ import_react7.default.createElement("option", { value: "failures" }, t("label.failures")),
    /* @__PURE__ */ import_react7.default.createElement("option", { value: "name" }, t("label.name"))
  ), /* @__PURE__ */ import_react7.default.createElement("label", { className: "dsr-check-pill" }, /* @__PURE__ */ import_react7.default.createElement("input", { type: "checkbox", checked: touchedOnly, onChange: (e) => setTouchedOnly(e.target.checked) }), /* @__PURE__ */ import_react7.default.createElement("span", null, t("label.touchedOnly"))), /* @__PURE__ */ import_react7.default.createElement(NativeTag, { tone: "neutral" }, filtered.length, " / ", allRows.length)), /* @__PURE__ */ import_react7.default.createElement("div", { className: "dsr-card", style: { padding: 0, overflow: "hidden" } }, filtered.length === 0 ? /* @__PURE__ */ import_react7.default.createElement("div", { style: { padding: 20 } }, /* @__PURE__ */ import_react7.default.createElement("p", { className: "dsr-muted" }, t("state.emptyFilter"))) : /* @__PURE__ */ import_react7.default.createElement("div", { className: "dsr-table-wrap" }, /* @__PURE__ */ import_react7.default.createElement("table", { className: "dsr-table" }, /* @__PURE__ */ import_react7.default.createElement("thead", null, /* @__PURE__ */ import_react7.default.createElement("tr", null, /* @__PURE__ */ import_react7.default.createElement("th", null, t("label.name")), /* @__PURE__ */ import_react7.default.createElement("th", null, t("label.sources")), /* @__PURE__ */ import_react7.default.createElement("th", { className: "dsr-num" }, t("label.exposures")), /* @__PURE__ */ import_react7.default.createElement("th", { className: "dsr-num" }, t("label.triggeredSessions")), /* @__PURE__ */ import_react7.default.createElement("th", null, t("label.triggerRate")), /* @__PURE__ */ import_react7.default.createElement("th", { className: "dsr-num" }, t("label.loads")), /* @__PURE__ */ import_react7.default.createElement("th", null, t("label.failureRate")), /* @__PURE__ */ import_react7.default.createElement("th", { className: "dsr-num" }, t("label.duplicates")), /* @__PURE__ */ import_react7.default.createElement("th", { className: "dsr-num" }, t("label.tokensAvg")))), /* @__PURE__ */ import_react7.default.createElement("tbody", null, filtered.map((row) => /* @__PURE__ */ import_react7.default.createElement("tr", { key: row.name }, /* @__PURE__ */ import_react7.default.createElement("td", null, /* @__PURE__ */ import_react7.default.createElement("button", { type: "button", className: "dsr-link", onClick: () => onNavigate({ view: "skill", name: row.name }) }, row.name), row.description && /* @__PURE__ */ import_react7.default.createElement("div", { className: "dsr-muted", style: { maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, row.description)), /* @__PURE__ */ import_react7.default.createElement("td", null, /* @__PURE__ */ import_react7.default.createElement("div", { style: { display: "flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ import_react7.default.createElement(NativeTag, { tone: "neutral" }, row.source ?? t("state.sourceUnknown")), /* @__PURE__ */ import_react7.default.createElement(EvidenceBadge, { evidence: row.sourceEvidence, t }))), /* @__PURE__ */ import_react7.default.createElement("td", { className: "dsr-num" }, row.exposures), /* @__PURE__ */ import_react7.default.createElement("td", { className: "dsr-num" }, row.sessions), /* @__PURE__ */ import_react7.default.createElement("td", null, /* @__PURE__ */ import_react7.default.createElement(RateMeter, { rate: row.triggerRate, unavailableLabel: unavail })), /* @__PURE__ */ import_react7.default.createElement("td", { className: "dsr-num" }, row.loads, row.userLoads > 0 && /* @__PURE__ */ import_react7.default.createElement("span", { className: "dsr-muted" }, " (+", row.userLoads, ")")), /* @__PURE__ */ import_react7.default.createElement("td", null, /* @__PURE__ */ import_react7.default.createElement(
    RateMeter,
    {
      rate: row.failureRate,
      unavailableLabel: unavail,
      tone: (row.failures ?? 0) > 0 ? "danger" : "ok"
    }
  )), /* @__PURE__ */ import_react7.default.createElement("td", { className: "dsr-num" }, row.duplicates), /* @__PURE__ */ import_react7.default.createElement("td", { className: "dsr-num" }, formatNumber(row.tokensAvg, unavail)))))))));
}

// src/client/views/SkillDetailView.tsx
var import_react8 = __toESM(require("react"), 1);
function SkillDetailView(props) {
  let { data, onNavigate, onOpenSkillsManager, lang, t } = props, [copied, setCopied] = (0, import_react8.useState)(!1), row = data?.row ?? {}, unavail = t("state.unavailable");
  async function handleCopyDiagnostic() {
    let kind = (row.failures ?? 0) > 0 ? "failures" : (row.loads ?? 0) === 0 ? "untriggered" : "catalog-budget";
    try {
      let res = await apiGet(
        `/prompt?kind=${kind}&skill=${encodeURIComponent(row.name)}&locale=${lang}`
      );
      await copyToClipboard(res.prompt), setCopied(!0), setTimeout(() => setCopied(!1), 2e3);
    } catch {
    }
  }
  return /* @__PURE__ */ import_react8.default.createElement("section", { className: "dsr-view dsr-view-skill", style: { display: "flex", flexDirection: "column", gap: 16 } }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react8.default.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } }, /* @__PURE__ */ import_react8.default.createElement(NativeButton, { variant: "ghost", onClick: () => onNavigate({ view: "skills" }) }, "\u2190 ", t("action.back")), /* @__PURE__ */ import_react8.default.createElement("h2", { style: { margin: 0, fontSize: 18, fontWeight: 650 }, className: "dsr-mono" }, row.name), /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "neutral" }, row.source ?? t("state.sourceUnknown")), /* @__PURE__ */ import_react8.default.createElement(EvidenceBadge, { evidence: row.sourceEvidence, t })), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react8.default.createElement(NativeButton, { onClick: () => void handleCopyDiagnostic() }, t(copied ? "action.copied" : "action.copyPrompt")), /* @__PURE__ */ import_react8.default.createElement(NativeButton, { onClick: () => onNavigate({ view: "compare", skill: row.name }) }, t("action.compareSkill")), onOpenSkillsManager && /* @__PURE__ */ import_react8.default.createElement(NativeButton, { variant: "primary", onClick: () => onOpenSkillsManager(row.name) }, t("action.openSkillsManager")))), row.description && /* @__PURE__ */ import_react8.default.createElement("p", { className: "dsr-muted" }, row.description), /* @__PURE__ */ import_react8.default.createElement("p", { className: "dsr-muted" }, data?.summary)), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-grid" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-label" }, t("label.exposures")), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(row.exposures, unavail))), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-label" }, t("label.triggeredSessions")), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(row.sessions, unavail)), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.triggeredInCatalog"), ": ", formatNumber(row.inCatalogTriggeredSessions, unavail))), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-label" }, t("label.triggerRate")), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-val", style: { fontSize: 17 } }, formatRatio(row.triggerRate, unavail))), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-label" }, t("label.loads")), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(row.loads, unavail)), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.userLoads"), ": ", formatNumber(row.userLoads, unavail), " \xB7 ", t("label.outsideCatalog"), ": ", formatNumber(row.outsideCatalogLoads, unavail))), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-label" }, t("label.failureRate")), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-val", style: { fontSize: 17, color: (row.failures ?? 0) > 0 ? "var(--dsr-danger)" : void 0 } }, formatRatio(row.failureRate, unavail))), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-label" }, t("label.tokensAvg")), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-val", style: { fontSize: 18 } }, formatNumber(row.tokensAvg, unavail)), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.charsAvg"), ": ", formatNumber(row.charsAvg, unavail)))), (data?.revisions ?? []).length > 0 && /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react8.default.createElement("h3", { className: "dsr-card-title" }, t("label.revisions")), /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "info" }, data.revisions.length)), data.revisions.map((rev, idx, arr) => {
    let prev = idx > 0 ? arr[idx - 1] : null;
    return /* @__PURE__ */ import_react8.default.createElement("div", { key: `${rev.hash}-${idx}`, style: { display: "flex", flexDirection: "column", gap: 6 } }, /* @__PURE__ */ import_react8.default.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } }, /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "brand" }, "v", idx + 1), /* @__PURE__ */ import_react8.default.createElement("span", { className: "dsr-mono dsr-muted" }, formatTimeShort(rev.firstSeenAt, unavail), " \u2192 ", formatTimeShort(rev.lastSeenAt, unavail)), /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "neutral" }, t("label.sessions"), ": ", rev.sessions), /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "neutral" }, t("label.loads"), ": ", rev.loads), rev.failures > 0 && /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "danger" }, t("label.failures"), ": ", rev.failures)), prev ? /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-diff-box" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-diff-del" }, "- ", prev.description), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-diff-add" }, "+ ", rev.description)) : /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-diff-box" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-diff-add" }, rev.description)));
  })), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-grid-2" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react8.default.createElement("h3", { className: "dsr-card-title" }, t("label.trend")), /* @__PURE__ */ import_react8.default.createElement(WeeklyTrendChart, { rows: data?.trend ?? [], t })), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react8.default.createElement("h3", { className: "dsr-card-title" }, t("label.coParticipants")), (data?.coParticipants ?? []).length === 0 ? /* @__PURE__ */ import_react8.default.createElement("p", { className: "dsr-muted" }, t("state.emptyFilter")) : /* @__PURE__ */ import_react8.default.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 8 } }, data.coParticipants.map((co) => /* @__PURE__ */ import_react8.default.createElement(
    "button",
    {
      key: co.name,
      type: "button",
      className: "dsr-btn",
      onClick: () => onNavigate({ view: "skill", name: co.name })
    },
    /* @__PURE__ */ import_react8.default.createElement("span", { className: "dsr-mono" }, co.name),
    /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "neutral" }, "\xD7", co.sessions, co.share != null ? ` (${co.share}%)` : "")
  ))), (data?.failureReasons ?? []).length > 0 && /* @__PURE__ */ import_react8.default.createElement("div", { style: { marginTop: 12 } }, /* @__PURE__ */ import_react8.default.createElement("h4", { className: "dsr-card-title", style: { marginBottom: 6 } }, t("label.failureReasons")), data.failureReasons.map((fr, i) => /* @__PURE__ */ import_react8.default.createElement("div", { key: i, className: "dsr-tl-row", style: { gridTemplateColumns: "1fr auto" } }, /* @__PURE__ */ import_react8.default.createElement("span", { className: "dsr-mono" }, fr.reason), /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "danger" }, "\xD7", fr.count)))))), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react8.default.createElement("h3", { className: "dsr-card-title" }, t("label.instances")), /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "neutral" }, (data?.instances ?? []).length)), (data?.instances ?? []).length === 0 ? /* @__PURE__ */ import_react8.default.createElement("p", { className: "dsr-muted" }, t("state.neverLoaded")) : /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-table-wrap" }, /* @__PURE__ */ import_react8.default.createElement("table", { className: "dsr-table" }, /* @__PURE__ */ import_react8.default.createElement("thead", null, /* @__PURE__ */ import_react8.default.createElement("tr", null, /* @__PURE__ */ import_react8.default.createElement("th", null, t("label.session")), /* @__PURE__ */ import_react8.default.createElement("th", null, t("label.trigger")), /* @__PURE__ */ import_react8.default.createElement("th", null, t("label.catalogStatus")), /* @__PURE__ */ import_react8.default.createElement("th", null, t("label.result")), /* @__PURE__ */ import_react8.default.createElement("th", { className: "dsr-num" }, t("label.chars")))), /* @__PURE__ */ import_react8.default.createElement("tbody", null, data.instances.map((inst) => /* @__PURE__ */ import_react8.default.createElement("tr", { key: `${inst.session}-${inst.id}` }, /* @__PURE__ */ import_react8.default.createElement("td", null, /* @__PURE__ */ import_react8.default.createElement(
    "button",
    {
      type: "button",
      className: "dsr-link",
      onClick: () => onNavigate({ view: "instance", sessionId: inst.session, instanceId: inst.id })
    },
    inst.sessionTitle || inst.session
  ), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-muted dsr-mono" }, inst.project, " \xB7 #", inst.trigger?.seq)), /* @__PURE__ */ import_react8.default.createElement("td", null, /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: inst.trigger?.kind === "user" ? "warn" : "brand" }, inst.trigger?.kind === "user" ? t("badge.user") : t("badge.model")), inst.repeat && /* @__PURE__ */ import_react8.default.createElement(import_react8.default.Fragment, null, " ", /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: "warn" }, t("badge.duplicate")))), /* @__PURE__ */ import_react8.default.createElement("td", null, /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: inst.catalog?.status === "in-catalog" ? "success" : inst.catalog?.status === "outside-catalog" ? "warn" : "neutral" }, t(`catalog.${inst.catalog?.status ?? "unobservable"}`))), /* @__PURE__ */ import_react8.default.createElement("td", null, /* @__PURE__ */ import_react8.default.createElement(NativeTag, { tone: inst.load?.ok === !1 ? "danger" : inst.load?.ok === !0 ? "success" : "neutral" }, inst.load?.ok === !1 ? t("badge.failure") : inst.load?.ok === !0 ? t("badge.ok") : t("badge.incomplete"))), /* @__PURE__ */ import_react8.default.createElement("td", { className: "dsr-num" }, formatNumber(inst.load?.chars, unavail)))))))), /* @__PURE__ */ import_react8.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react8.default.createElement("h3", { className: "dsr-card-title" }, t("label.howNumbers")), (data?.evidence ?? []).map((item, idx) => /* @__PURE__ */ import_react8.default.createElement("div", { key: idx, style: { display: "flex", alignItems: "center", gap: 8 } }, /* @__PURE__ */ import_react8.default.createElement(EvidenceBadge, { evidence: item.evidence, t }), /* @__PURE__ */ import_react8.default.createElement("span", { className: "dsr-muted" }, item.text)))));
}

// src/client/views/SessionsView.tsx
var import_react10 = __toESM(require("react"), 1);

// src/client/components/VirtualList.tsx
var import_react9 = __toESM(require("react"), 1);
function VirtualTableBody(props) {
  let { rows, rowHeight = 42, maxHeight = 560, overscan = 10, renderHeader, renderRow } = props, [scrollTop, setScrollTop] = (0, import_react9.useState)(0), shouldVirtualize = rows.length > 80, { start, end, padTop, padBottom } = (0, import_react9.useMemo)(() => {
    if (!shouldVirtualize) return { start: 0, end: rows.length, padTop: 0, padBottom: 0 };
    let visible = Math.ceil(maxHeight / rowHeight), s = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan), e = Math.min(rows.length, s + visible + overscan * 2);
    return {
      start: s,
      end: e,
      padTop: s * rowHeight,
      padBottom: Math.max(0, (rows.length - e) * rowHeight)
    };
  }, [shouldVirtualize, rows.length, scrollTop, maxHeight, rowHeight, overscan]), slice = rows.slice(start, end);
  return /* @__PURE__ */ import_react9.default.createElement(
    "div",
    {
      className: "dsr-table-wrap",
      style: shouldVirtualize ? { maxHeight, overflowY: "auto" } : void 0,
      onScroll: shouldVirtualize ? (e) => setScrollTop(e.currentTarget.scrollTop) : void 0
    },
    /* @__PURE__ */ import_react9.default.createElement("table", { className: "dsr-table" }, /* @__PURE__ */ import_react9.default.createElement("thead", null, renderHeader()), /* @__PURE__ */ import_react9.default.createElement("tbody", null, padTop > 0 && /* @__PURE__ */ import_react9.default.createElement("tr", { "aria-hidden": "true" }, /* @__PURE__ */ import_react9.default.createElement("td", { colSpan: 20, style: { height: padTop, padding: 0, border: "none" } })), slice.map((row, idx) => renderRow(row, start + idx)), padBottom > 0 && /* @__PURE__ */ import_react9.default.createElement("tr", { "aria-hidden": "true" }, /* @__PURE__ */ import_react9.default.createElement("td", { colSpan: 20, style: { height: padBottom, padding: 0, border: "none" } }))))
  );
}

// src/client/views/SessionsView.tsx
function SessionsView(props) {
  let { data, onNavigate, t } = props, [query, setQuery] = (0, import_react10.useState)(""), [project, setProject] = (0, import_react10.useState)(""), [touchedOnly, setTouchedOnly] = (0, import_react10.useState)(!1), [excludeSubagents, setExcludeSubagents] = (0, import_react10.useState)(!1), unavail = t("state.unavailable"), allRows = data?.rows ?? [], projects = (0, import_react10.useMemo)(
    () => [...new Set(allRows.map((r) => r.project).filter(Boolean))].sort(),
    [allRows]
  ), filtered = (0, import_react10.useMemo)(() => {
    let q = query.trim().toLowerCase();
    return allRows.filter((row) => !(project && row.project !== project || touchedOnly && (row.loads ?? 0) + (row.userLoads ?? 0) === 0 || excludeSubagents && (row.origin === "subagent" || (row.depth ?? 0) > 0) || q && !`${row.title} ${row.project} ${row.id} ${(row.skills ?? []).join(" ")}`.toLowerCase().includes(q)));
  }, [allRows, query, project, touchedOnly, excludeSubagents]);
  return /* @__PURE__ */ import_react10.default.createElement("section", { className: "dsr-view dsr-view-sessions", style: { display: "flex", flexDirection: "column", gap: 14 } }, /* @__PURE__ */ import_react10.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react10.default.createElement(
    NativeInput,
    {
      value: query,
      onChange: setQuery,
      placeholder: t("state.searchPlaceholder"),
      className: "dsr-search"
    }
  ), /* @__PURE__ */ import_react10.default.createElement(
    "select",
    {
      className: "dsr-select",
      "aria-label": t("label.project"),
      value: project,
      onChange: (e) => setProject(e.target.value)
    },
    /* @__PURE__ */ import_react10.default.createElement("option", { value: "" }, t("label.allProjects")),
    projects.map((p) => /* @__PURE__ */ import_react10.default.createElement("option", { key: p, value: p }, p))
  ), /* @__PURE__ */ import_react10.default.createElement("label", { className: "dsr-check-pill" }, /* @__PURE__ */ import_react10.default.createElement("input", { type: "checkbox", checked: touchedOnly, onChange: (e) => setTouchedOnly(e.target.checked) }), /* @__PURE__ */ import_react10.default.createElement("span", null, t("label.touchedSkillsOnly"))), /* @__PURE__ */ import_react10.default.createElement("label", { className: "dsr-check-pill" }, /* @__PURE__ */ import_react10.default.createElement("input", { type: "checkbox", checked: excludeSubagents, onChange: (e) => setExcludeSubagents(e.target.checked) }), /* @__PURE__ */ import_react10.default.createElement("span", null, t("label.excludeSubagents"))), /* @__PURE__ */ import_react10.default.createElement(NativeTag, { tone: "neutral" }, filtered.length, " / ", allRows.length)), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dsr-card", style: { padding: 0, overflow: "hidden" } }, filtered.length === 0 ? /* @__PURE__ */ import_react10.default.createElement("div", { style: { padding: 20 } }, /* @__PURE__ */ import_react10.default.createElement("p", { className: "dsr-muted" }, t("state.emptyFilter"))) : /* @__PURE__ */ import_react10.default.createElement(
    VirtualTableBody,
    {
      rows: filtered,
      renderHeader: () => /* @__PURE__ */ import_react10.default.createElement("tr", null, /* @__PURE__ */ import_react10.default.createElement("th", null, t("label.session")), /* @__PURE__ */ import_react10.default.createElement("th", null, t("label.project")), /* @__PURE__ */ import_react10.default.createElement("th", { className: "dsr-num" }, t("label.turns")), /* @__PURE__ */ import_react10.default.createElement("th", { className: "dsr-num" }, t("label.catalogRevisions")), /* @__PURE__ */ import_react10.default.createElement("th", { className: "dsr-num" }, t("label.loads")), /* @__PURE__ */ import_react10.default.createElement("th", { className: "dsr-num" }, t("label.failures")), /* @__PURE__ */ import_react10.default.createElement("th", null, t("label.capture"))),
      renderRow: (row) => /* @__PURE__ */ import_react10.default.createElement("tr", { key: row.id }, /* @__PURE__ */ import_react10.default.createElement("td", null, /* @__PURE__ */ import_react10.default.createElement("button", { type: "button", className: "dsr-link", onClick: () => onNavigate({ view: "session", id: row.id }) }, row.title), /* @__PURE__ */ import_react10.default.createElement("div", { className: "dsr-muted dsr-mono" }, formatTimeShort(row.updatedAt, unavail), (row.origin === "subagent" || (row.depth ?? 0) > 0) && /* @__PURE__ */ import_react10.default.createElement(import_react10.default.Fragment, null, " \xB7 ", /* @__PURE__ */ import_react10.default.createElement(NativeTag, { tone: "info" }, t("badge.subagent"))), (row.skills ?? []).length > 0 && ` \xB7 ${row.skills.slice(0, 4).join(", ")}`)), /* @__PURE__ */ import_react10.default.createElement("td", null, /* @__PURE__ */ import_react10.default.createElement(NativeTag, { tone: "neutral" }, row.project)), /* @__PURE__ */ import_react10.default.createElement("td", { className: "dsr-num" }, row.turns), /* @__PURE__ */ import_react10.default.createElement("td", { className: "dsr-num" }, row.catalogRevisions), /* @__PURE__ */ import_react10.default.createElement("td", { className: "dsr-num" }, row.loads, row.userLoads > 0 && /* @__PURE__ */ import_react10.default.createElement("span", { className: "dsr-muted" }, " (+", row.userLoads, ")")), /* @__PURE__ */ import_react10.default.createElement("td", { className: "dsr-num" }, row.failures > 0 ? /* @__PURE__ */ import_react10.default.createElement(NativeTag, { tone: "danger" }, row.failures) : "0"), /* @__PURE__ */ import_react10.default.createElement("td", null, /* @__PURE__ */ import_react10.default.createElement(EvidenceBadge, { evidence: row.captureEvidence, t })))
    }
  )));
}

// src/client/views/SessionDetailView.tsx
var import_react11 = __toESM(require("react"), 1);
function SessionDetailView(props) {
  let { data, onNavigate, onOpenSession, t } = props, rec = data?.record ?? {}, summary = data?.summary ?? {}, counts = rec.counts ?? {}, unavail = t("state.unavailable"), toneForTimeline = (type) => type === "catalog" ? "info" : type === "load" ? "brand" : type === "invoke" ? "warn" : type === "result" ? "success" : type === "compact" ? "warn" : "neutral";
  return /* @__PURE__ */ import_react11.default.createElement("section", { className: "dsr-view dsr-view-session", style: { display: "flex", flexDirection: "column", gap: 16 } }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react11.default.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } }, /* @__PURE__ */ import_react11.default.createElement(NativeButton, { variant: "ghost", onClick: () => onNavigate({ view: "sessions" }) }, "\u2190 ", t("action.back")), /* @__PURE__ */ import_react11.default.createElement("h2", { style: { margin: 0, fontSize: 17, fontWeight: 650 } }, summary.title || rec.session?.id), /* @__PURE__ */ import_react11.default.createElement(NativeTag, { tone: "neutral" }, summary.project || rec.session?.project), /* @__PURE__ */ import_react11.default.createElement(EvidenceBadge, { evidence: data?.capture?.evidence, t })), onOpenSession && rec.session?.id && /* @__PURE__ */ import_react11.default.createElement(NativeButton, { variant: "primary", onClick: () => onOpenSession(rec.session.id) }, t("action.openSession"))), /* @__PURE__ */ import_react11.default.createElement("p", { className: "dsr-muted" }, data?.sentences?.session)), data?.notice && /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-banner", role: "note" }, /* @__PURE__ */ import_react11.default.createElement("span", null, data.notice), /* @__PURE__ */ import_react11.default.createElement(EvidenceBadge, { evidence: data?.capture?.evidence, t })), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-grid" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-label" }, t("label.turns")), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(counts.turns, unavail))), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-label" }, t("label.catalogRevisions")), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(summary.catalogRevisions, unavail)), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.catalogMessages"), ": ", formatNumber(counts.catalogMessages, unavail))), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-label" }, t("label.loads")), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(counts.loads, unavail)), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-sub" }, t("label.userLoads"), ": ", formatNumber(counts.userLoads, unavail))), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-label" }, t("label.failures")), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-val", style: { color: (counts.failures ?? 0) > 0 ? "var(--dsr-danger)" : void 0 } }, formatNumber(counts.failures, unavail))), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-label" }, t("label.duplicates")), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-val" }, formatNumber(counts.duplicates, unavail))), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-label" }, t("label.catalogChars")), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-kpi-val", style: { fontSize: 18 } }, formatNumber(counts.catalogChars, unavail)))), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react11.default.createElement("h3", { className: "dsr-card-title" }, t("label.swimlane")), /* @__PURE__ */ import_react11.default.createElement(EvidenceBadge, { evidence: { kind: "fact", source: "log", reason: null, at: null }, t })), /* @__PURE__ */ import_react11.default.createElement(
    SessionSwimlane,
    {
      catalogs: rec.catalogs ?? [],
      instances: rec.instances ?? [],
      compactions: rec.compactions ?? [],
      onSelectInstance: (id) => onNavigate({ view: "instance", sessionId: rec.session.id, instanceId: id }),
      t
    }
  )), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react11.default.createElement("h3", { className: "dsr-card-title" }, t("label.instances")), /* @__PURE__ */ import_react11.default.createElement(NativeTag, { tone: "neutral" }, (rec.instances ?? []).length)), (rec.instances ?? []).length === 0 ? /* @__PURE__ */ import_react11.default.createElement("p", { className: "dsr-muted" }, t("state.neverLoaded")) : /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-table-wrap" }, /* @__PURE__ */ import_react11.default.createElement("table", { className: "dsr-table" }, /* @__PURE__ */ import_react11.default.createElement("thead", null, /* @__PURE__ */ import_react11.default.createElement("tr", null, /* @__PURE__ */ import_react11.default.createElement("th", null, t("label.instance")), /* @__PURE__ */ import_react11.default.createElement("th", null, t("label.trigger")), /* @__PURE__ */ import_react11.default.createElement("th", null, t("label.catalogStatus")), /* @__PURE__ */ import_react11.default.createElement("th", null, t("label.result")), /* @__PURE__ */ import_react11.default.createElement("th", { className: "dsr-num" }, t("label.chars")))), /* @__PURE__ */ import_react11.default.createElement("tbody", null, rec.instances.map((inst) => /* @__PURE__ */ import_react11.default.createElement("tr", { key: inst.id }, /* @__PURE__ */ import_react11.default.createElement("td", null, /* @__PURE__ */ import_react11.default.createElement(
    "button",
    {
      type: "button",
      className: "dsr-link dsr-mono",
      onClick: () => onNavigate({ view: "instance", sessionId: rec.session.id, instanceId: inst.id })
    },
    inst.skill
  ), /* @__PURE__ */ import_react11.default.createElement("span", { className: "dsr-muted dsr-mono" }, " #", inst.trigger?.seq)), /* @__PURE__ */ import_react11.default.createElement("td", null, /* @__PURE__ */ import_react11.default.createElement(NativeTag, { tone: inst.trigger?.kind === "user" ? "warn" : "brand" }, inst.trigger?.kind === "user" ? t("badge.user") : t("badge.model")), inst.repeat && /* @__PURE__ */ import_react11.default.createElement(import_react11.default.Fragment, null, " ", /* @__PURE__ */ import_react11.default.createElement(NativeTag, { tone: "warn" }, t("badge.duplicate")))), /* @__PURE__ */ import_react11.default.createElement("td", null, /* @__PURE__ */ import_react11.default.createElement("div", { style: { display: "flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ import_react11.default.createElement(NativeTag, { tone: inst.catalog?.status === "in-catalog" ? "success" : inst.catalog?.status === "outside-catalog" ? "warn" : "neutral" }, t(`catalog.${inst.catalog?.status ?? "unobservable"}`)), /* @__PURE__ */ import_react11.default.createElement(EvidenceBadge, { evidence: inst.catalogEvidence, t }))), /* @__PURE__ */ import_react11.default.createElement("td", null, /* @__PURE__ */ import_react11.default.createElement(NativeTag, { tone: inst.load?.ok === !1 ? "danger" : inst.load?.ok === !0 ? "success" : "neutral" }, inst.load?.ok === !1 ? t("badge.failure") : inst.load?.ok === !0 ? t("badge.ok") : t("badge.incomplete"))), /* @__PURE__ */ import_react11.default.createElement("td", { className: "dsr-num" }, formatNumber(inst.load?.chars, unavail)))))))), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react11.default.createElement("h3", { className: "dsr-card-title" }, t("label.timeline")), /* @__PURE__ */ import_react11.default.createElement(NativeTag, { tone: "neutral" }, (rec.timeline ?? []).length)), /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-timeline" }, (rec.timeline ?? []).map((ev, idx) => /* @__PURE__ */ import_react11.default.createElement("div", { key: `${ev.seq}-${ev.type}-${idx}`, className: "dsr-tl-row" }, /* @__PURE__ */ import_react11.default.createElement("span", { className: "dsr-mono dsr-muted" }, "#", ev.seq), /* @__PURE__ */ import_react11.default.createElement(NativeTag, { tone: toneForTimeline(ev.type) }, t(`timeline.${ev.type}`)), /* @__PURE__ */ import_react11.default.createElement("div", null, ev.instanceId ? /* @__PURE__ */ import_react11.default.createElement(
    "button",
    {
      type: "button",
      className: "dsr-link",
      onClick: () => onNavigate({ view: "instance", sessionId: rec.session.id, instanceId: ev.instanceId })
    },
    ev.label
  ) : /* @__PURE__ */ import_react11.default.createElement("span", null, ev.label)), ev.turn != null && /* @__PURE__ */ import_react11.default.createElement("span", { className: "dsr-mono dsr-muted" }, "T", ev.turn))))), (rec.blanks ?? []).length > 0 && /* @__PURE__ */ import_react11.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react11.default.createElement("h3", { className: "dsr-card-title" }, t("label.blanks")), /* @__PURE__ */ import_react11.default.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 8 } }, rec.blanks.map((b, i) => /* @__PURE__ */ import_react11.default.createElement(NativeTag, { key: i, tone: "neutral" }, "T", b.fromTurn, "\u2013T", b.toTurn, " (", b.turns, " ", t("label.turnsUnit"), ")")))));
}

// src/client/views/InstanceDetailView.tsx
var import_react12 = __toESM(require("react"), 1);
function InstanceDetailView(props) {
  let { data, onNavigate, onOpenSession, t } = props, inst = data?.instance ?? {}, session = data?.session ?? {};
  return /* @__PURE__ */ import_react12.default.createElement("section", { className: "dsr-view dsr-view-instance", style: { display: "flex", flexDirection: "column", gap: 16 } }, /* @__PURE__ */ import_react12.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react12.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react12.default.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } }, /* @__PURE__ */ import_react12.default.createElement(
    NativeButton,
    {
      variant: "ghost",
      onClick: () => session.id && onNavigate({ view: "session", id: session.id })
    },
    "\u2190 ",
    t("action.back")
  ), /* @__PURE__ */ import_react12.default.createElement("h2", { style: { margin: 0, fontSize: 18, fontWeight: 650 }, className: "dsr-mono" }, inst.skill), /* @__PURE__ */ import_react12.default.createElement(NativeTag, { tone: "neutral" }, inst.id), /* @__PURE__ */ import_react12.default.createElement(EvidenceBadge, { evidence: data?.catalogEvidence, t })), /* @__PURE__ */ import_react12.default.createElement("div", { className: "dsr-toolbar" }, inst.skill && /* @__PURE__ */ import_react12.default.createElement(NativeButton, { onClick: () => onNavigate({ view: "skill", name: inst.skill }) }, inst.skill, " \u2192"), onOpenSession && session.id && /* @__PURE__ */ import_react12.default.createElement(NativeButton, { variant: "primary", onClick: () => onOpenSession(session.id) }, t("action.openSession")))), /* @__PURE__ */ import_react12.default.createElement("p", { className: "dsr-muted" }, session.title || session.id, " ", session.project ? `\xB7 ${session.project}` : "")), data?.notice && /* @__PURE__ */ import_react12.default.createElement("div", { className: "dsr-banner", role: "note" }, /* @__PURE__ */ import_react12.default.createElement("span", null, data.notice), /* @__PURE__ */ import_react12.default.createElement(EvidenceBadge, { evidence: data?.capture?.evidence, t })), /* @__PURE__ */ import_react12.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react12.default.createElement("ul", { style: { margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 } }, (data?.sentences ?? []).map((sentence, i) => /* @__PURE__ */ import_react12.default.createElement("li", { key: i }, sentence)))), /* @__PURE__ */ import_react12.default.createElement("div", { className: "dsr-grid-2" }, (data?.sections ?? []).map((section) => /* @__PURE__ */ import_react12.default.createElement("div", { key: section.key, className: "dsr-card" }, /* @__PURE__ */ import_react12.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react12.default.createElement("h3", { className: "dsr-card-title" }, t(`section.${section.key}`) !== `section.${section.key}` ? t(`section.${section.key}`) : section.title), /* @__PURE__ */ import_react12.default.createElement(EvidenceBadge, { evidence: section.evidence, t })), /* @__PURE__ */ import_react12.default.createElement("div", { className: "dsr-table-wrap" }, /* @__PURE__ */ import_react12.default.createElement("table", { className: "dsr-table" }, /* @__PURE__ */ import_react12.default.createElement("tbody", null, (section.rows ?? []).map((row, idx) => /* @__PURE__ */ import_react12.default.createElement("tr", { key: idx }, /* @__PURE__ */ import_react12.default.createElement("th", { style: { width: "34%", textTransform: "none" } }, row.key), /* @__PURE__ */ import_react12.default.createElement("td", { style: { wordBreak: "break-word" } }, row.value), /* @__PURE__ */ import_react12.default.createElement("td", { style: { width: "1%", whiteSpace: "nowrap" } }, /* @__PURE__ */ import_react12.default.createElement(EvidenceBadge, { evidence: row.evidence, t })))))))))), /* @__PURE__ */ import_react12.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react12.default.createElement("h3", { className: "dsr-card-title" }, t("label.howNumbers")), (data?.evidence ?? []).map((item, idx) => /* @__PURE__ */ import_react12.default.createElement("div", { key: idx, style: { display: "flex", alignItems: "center", gap: 8 } }, /* @__PURE__ */ import_react12.default.createElement(EvidenceBadge, { evidence: item.evidence, t }), /* @__PURE__ */ import_react12.default.createElement("span", { className: "dsr-muted" }, item.text)))));
}

// src/client/views/CompareView.tsx
var import_react13 = __toESM(require("react"), 1);
function formatDelta(n, suffix = "") {
  return typeof n != "number" || !Number.isFinite(n) ? "\u2014" : n === 0 ? `0${suffix}` : `${n > 0 ? "+" : ""}${n}${suffix}`;
}
function CompareView(props) {
  let { data, splitAt, skillFilter, onApply, onNavigate, t } = props, [draftDate, setDraftDate] = (0, import_react13.useState)(splitAt), [draftSkill, setDraftSkill] = (0, import_react13.useState)(skillFilter), unavail = t("state.unavailable"), before = data?.before ?? {}, after = data?.after ?? {}, delta = data?.delta ?? {}, catalogDiff = data?.catalogDiff ?? null;
  return /* @__PURE__ */ import_react13.default.createElement("section", { className: "dsr-view dsr-view-compare", style: { display: "flex", flexDirection: "column", gap: 16 } }, /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-toolbar", style: { justifyContent: "space-between" } }, /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react13.default.createElement("label", { style: { display: "inline-flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ import_react13.default.createElement("span", { className: "dsr-muted" }, t("label.splitAt")), /* @__PURE__ */ import_react13.default.createElement(
    NativeInput,
    {
      type: "date",
      value: draftDate,
      onChange: setDraftDate,
      ariaLabel: t("label.splitAt")
    }
  )), /* @__PURE__ */ import_react13.default.createElement(
    NativeInput,
    {
      value: draftSkill,
      onChange: setDraftSkill,
      placeholder: t("state.skillSearchPlaceholder")
    }
  ), /* @__PURE__ */ import_react13.default.createElement(
    NativeButton,
    {
      variant: "primary",
      onClick: () => onApply({ splitAt: draftDate, skill: draftSkill.trim() })
    },
    t("action.search")
  )), /* @__PURE__ */ import_react13.default.createElement(NativeTag, { tone: "neutral" }, before.sessions ?? 0, " \u2192 ", after.sessions ?? 0, " ", t("label.sessions")))), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-grid-3" }, /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react13.default.createElement("h3", { className: "dsr-card-title" }, t("label.before")), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-mono" }, t("label.sessions"), ": ", formatNumber(before.sessions, unavail), " \xB7 ", t("label.loads"), ": ", formatNumber(before.loads, unavail)), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-muted" }, t("label.failureRate"), ": ", formatRatio(before.failureRate, unavail), " \xB7 ", t("label.duplicates"), ": ", formatNumber(before.duplicates, unavail))), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react13.default.createElement("h3", { className: "dsr-card-title" }, t("label.after")), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-mono" }, t("label.sessions"), ": ", formatNumber(after.sessions, unavail), " \xB7 ", t("label.loads"), ": ", formatNumber(after.loads, unavail)), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-muted" }, t("label.failureRate"), ": ", formatRatio(after.failureRate, unavail), " \xB7 ", t("label.duplicates"), ": ", formatNumber(after.duplicates, unavail))), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react13.default.createElement("h3", { className: "dsr-card-title" }, t("label.delta")), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-mono" }, t("label.loads"), ": ", formatDelta(delta.loads), " \xB7 ", t("label.failures"), ": ", formatDelta(delta.failures)), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-muted" }, t("label.failureRate"), ": ", formatDelta(delta.failureRatePp, "pp"), " \xB7 ", t("label.catalogChars"), ": ", formatDelta(delta.catalogChars)))), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-card", style: { padding: 0, overflow: "hidden" } }, /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-table-wrap" }, /* @__PURE__ */ import_react13.default.createElement("table", { className: "dsr-table" }, /* @__PURE__ */ import_react13.default.createElement("thead", null, /* @__PURE__ */ import_react13.default.createElement("tr", null, /* @__PURE__ */ import_react13.default.createElement("th", null, t("label.name")), /* @__PURE__ */ import_react13.default.createElement("th", { className: "dsr-num" }, t("label.before"), " (", t("label.loads"), ")"), /* @__PURE__ */ import_react13.default.createElement("th", { className: "dsr-num" }, t("label.after"), " (", t("label.loads"), ")"), /* @__PURE__ */ import_react13.default.createElement("th", { className: "dsr-num" }, "\u0394 ", t("label.loads")), /* @__PURE__ */ import_react13.default.createElement("th", { className: "dsr-num" }, "\u0394 ", t("label.triggerRate")), /* @__PURE__ */ import_react13.default.createElement("th", { className: "dsr-num" }, "\u0394 ", t("label.failureRate")), /* @__PURE__ */ import_react13.default.createElement("th", { className: "dsr-num" }, "\u0394 ", t("label.charsAvg")))), /* @__PURE__ */ import_react13.default.createElement("tbody", null, (data?.skills ?? []).map((row) => /* @__PURE__ */ import_react13.default.createElement("tr", { key: row.name }, /* @__PURE__ */ import_react13.default.createElement("td", null, /* @__PURE__ */ import_react13.default.createElement("button", { type: "button", className: "dsr-link dsr-mono", onClick: () => onNavigate({ view: "skill", name: row.name }) }, row.name), row.descriptionChanged && /* @__PURE__ */ import_react13.default.createElement(import_react13.default.Fragment, null, " ", /* @__PURE__ */ import_react13.default.createElement(NativeTag, { tone: "info" }, "desc \u0394"))), /* @__PURE__ */ import_react13.default.createElement("td", { className: "dsr-num" }, row.before?.loads ?? 0), /* @__PURE__ */ import_react13.default.createElement("td", { className: "dsr-num" }, row.after?.loads ?? 0), /* @__PURE__ */ import_react13.default.createElement("td", { className: "dsr-num" }, formatDelta(row.delta?.loads)), /* @__PURE__ */ import_react13.default.createElement("td", { className: "dsr-num" }, formatDelta(row.delta?.triggerRatePp, "pp")), /* @__PURE__ */ import_react13.default.createElement("td", { className: "dsr-num" }, formatDelta(row.delta?.failureRatePp, "pp")), /* @__PURE__ */ import_react13.default.createElement("td", { className: "dsr-num" }, formatDelta(row.delta?.charsAvg)))))))), catalogDiff && (catalogDiff.added.length > 0 || catalogDiff.removed.length > 0 || catalogDiff.changed.length > 0) && /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react13.default.createElement("h3", { className: "dsr-card-title" }, t("label.catalogDiff")), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react13.default.createElement(NativeTag, { tone: "success" }, "+", catalogDiff.added.length), /* @__PURE__ */ import_react13.default.createElement(NativeTag, { tone: "danger" }, "-", catalogDiff.removed.length), /* @__PURE__ */ import_react13.default.createElement(NativeTag, { tone: "info" }, "~", catalogDiff.changed.length))), catalogDiff.changed.map((ch) => /* @__PURE__ */ import_react13.default.createElement("div", { key: ch.name, style: { display: "flex", flexDirection: "column", gap: 4 } }, /* @__PURE__ */ import_react13.default.createElement("span", { className: "dsr-mono", style: { fontWeight: 600 } }, ch.name), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-diff-box" }, /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-diff-del" }, "- ", ch.before), /* @__PURE__ */ import_react13.default.createElement("div", { className: "dsr-diff-add" }, "+ ", ch.after))))));
}

// src/client/surfaces/BundleConfigCard.tsx
var import_react14 = __toESM(require("react"), 1);
function BundleConfigCard(props) {
  let { t } = props, [cfg, setCfg] = (0, import_react14.useState)(null), [saved, setSaved] = (0, import_react14.useState)(!1), [error, setError] = (0, import_react14.useState)(null), [authRequired, setAuthRequired] = (0, import_react14.useState)(!1), [tokenDraft, setTokenDraft] = (0, import_react14.useState)(""), [tick, setTick] = (0, import_react14.useState)(0);
  (0, import_react14.useEffect)(() => onTokenChange(() => setTick((v) => v + 1)), []), (0, import_react14.useEffect)(() => {
    let active = !0;
    return apiGet("/config").then((data) => {
      active && (setCfg(data), setAuthRequired(!1), setError(null));
    }).catch((err) => {
      active && (isAuthError(err) ? (setAuthRequired(!0), setError(null)) : setError(err?.message ?? "load failed"));
    }), () => {
      active = !1;
    };
  }, [tick]);
  async function update(patch) {
    setError(null);
    try {
      let res = await apiPost("/config", patch);
      setCfg(res.config), setSaved(!0), setTimeout(() => setSaved(!1), 1800);
    } catch (err) {
      isAuthError(err) ? setAuthRequired(!0) : setError(err?.message ?? "save failed");
    }
  }
  return authRequired ? /* @__PURE__ */ import_react14.default.createElement("div", { className: "dsr-root", style: { height: "auto", minHeight: 0, background: "transparent" } }, /* @__PURE__ */ import_react14.default.createElement("div", { style: { fontWeight: 600, marginBottom: 4 } }, t("auth.requiredTitle")), /* @__PURE__ */ import_react14.default.createElement("p", { className: "dsr-muted", style: { marginTop: 0 } }, t("auth.requiredHint")), /* @__PURE__ */ import_react14.default.createElement(
    "form",
    {
      className: "dsr-toolbar",
      onSubmit: (e) => {
        e.preventDefault(), tokenDraft.trim() && (setStoredToken(tokenDraft.trim()), setTokenDraft(""), setTick((v) => v + 1));
      }
    },
    /* @__PURE__ */ import_react14.default.createElement(
      "input",
      {
        type: "password",
        className: "dsr-input",
        style: { flex: 1 },
        placeholder: t("auth.placeholder"),
        value: tokenDraft,
        onChange: (e) => setTokenDraft(e.target.value),
        autoComplete: "off"
      }
    ),
    /* @__PURE__ */ import_react14.default.createElement(NativeButton, { variant: "primary", type: "submit" }, t("auth.unlock"))
  )) : error ? /* @__PURE__ */ import_react14.default.createElement("p", { className: "dsr-muted" }, error) : cfg ? /* @__PURE__ */ import_react14.default.createElement("div", { className: "dsr-root", style: { height: "auto", minHeight: 0, background: "transparent" } }, /* @__PURE__ */ import_react14.default.createElement("div", { className: "dsr-config-row" }, /* @__PURE__ */ import_react14.default.createElement("div", null, /* @__PURE__ */ import_react14.default.createElement("div", { style: { fontWeight: 550 } }, t("settings.capture"))), /* @__PURE__ */ import_react14.default.createElement(
    NativeSwitch,
    {
      checked: !!cfg.capture?.enabled,
      label: t("settings.capture"),
      onChange: (enabled) => void update({ capture: { enabled } })
    }
  )), /* @__PURE__ */ import_react14.default.createElement("div", { className: "dsr-config-row" }, /* @__PURE__ */ import_react14.default.createElement("div", null, /* @__PURE__ */ import_react14.default.createElement("div", { style: { fontWeight: 550 } }, t("settings.autoRefresh"))), /* @__PURE__ */ import_react14.default.createElement(
    NativeSwitch,
    {
      checked: !!cfg.index?.autoRefresh,
      label: t("settings.autoRefresh"),
      onChange: (autoRefresh) => void update({ index: { autoRefresh } })
    }
  )), /* @__PURE__ */ import_react14.default.createElement("div", { className: "dsr-config-row" }, /* @__PURE__ */ import_react14.default.createElement("div", null, /* @__PURE__ */ import_react14.default.createElement("div", { style: { fontWeight: 550 } }, t("settings.rightSidebar"))), /* @__PURE__ */ import_react14.default.createElement(
    NativeSwitch,
    {
      checked: cfg.ui?.showRightSidebarTab !== !1,
      label: t("settings.rightSidebar"),
      onChange: (showRightSidebarTab) => void update({ ui: { showRightSidebarTab } })
    }
  )), /* @__PURE__ */ import_react14.default.createElement("div", { className: "dsr-config-row" }, /* @__PURE__ */ import_react14.default.createElement("div", null, /* @__PURE__ */ import_react14.default.createElement("div", { style: { fontWeight: 550 } }, t("settings.agentTool")), /* @__PURE__ */ import_react14.default.createElement("div", { className: "dsr-muted" }, t("settings.agentToolHint"))), /* @__PURE__ */ import_react14.default.createElement(
    NativeSwitch,
    {
      checked: !!cfg.agentTool?.enabled,
      label: t("settings.agentTool"),
      onChange: (enabled) => void update({ agentTool: { enabled } })
    }
  )), saved && /* @__PURE__ */ import_react14.default.createElement("div", { style: { paddingTop: 8 } }, /* @__PURE__ */ import_react14.default.createElement(NativeTag, { tone: "success" }, t("settings.saved")))) : /* @__PURE__ */ import_react14.default.createElement("p", { className: "dsr-muted" }, t("state.loading"));
}

// src/client/surfaces/MainWorkspace.tsx
function MainWorkspace(props) {
  let { initialRoute, onOpenSession, onOpenSkillsManager, lang, t } = props, [route, setRoute] = (0, import_react15.useState)(
    () => initialRoute ?? (typeof window < "u" ? parseHash(window.location.hash) : { view: "overview" })
  ), [status, setStatus] = (0, import_react15.useState)(null), [data, setData] = (0, import_react15.useState)(null), [loading, setLoading] = (0, import_react15.useState)(!0), [error, setError] = (0, import_react15.useState)(null), [authRequired, setAuthRequired] = (0, import_react15.useState)(!1), [tokenInput, setTokenInput] = (0, import_react15.useState)(""), [authError, setAuthError] = (0, import_react15.useState)(null), [hasToken, setHasToken] = (0, import_react15.useState)(() => !!getStoredToken()), [indexing, setIndexing] = (0, import_react15.useState)(!1), [tick, setTick] = (0, import_react15.useState)(0), [paletteOpen, setPaletteOpen] = (0, import_react15.useState)(!1), [settingsOpen, setSettingsOpen] = (0, import_react15.useState)(!1), [paletteIndex, setPaletteIndex] = (0, import_react15.useState)({ skills: [], sessions: [] }), [ovProject, setOvProject] = (0, import_react15.useState)(""), [ovExcludeSubagents, setOvExcludeSubagents] = (0, import_react15.useState)(!1), [skillSort, setSkillSort] = (0, import_react15.useState)("loads"), [compareSplitAt, setCompareSplitAt] = (0, import_react15.useState)(""), [compareSkill, setCompareSkill] = (0, import_react15.useState)(""), navigate = (0, import_react15.useCallback)((next) => {
    if (setRoute(next), next.view === "compare" && next.skill && setCompareSkill(next.skill), typeof window < "u") {
      let nextHash = routeToHash(next);
      window.location.hash !== nextHash && (window.location.hash = nextHash);
    }
  }, []);
  (0, import_react15.useEffect)(() => {
    if (typeof window > "u") return;
    let onHash = () => setRoute(parseHash(window.location.hash));
    return window.addEventListener("hashchange", onHash), () => window.removeEventListener("hashchange", onHash);
  }, []), (0, import_react15.useEffect)(() => {
    if (typeof window > "u") return;
    let onKey = (e) => {
      (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && (e.preventDefault(), setPaletteOpen((prev) => !prev));
    };
    return window.addEventListener("keydown", onKey), () => window.removeEventListener("keydown", onKey);
  }, []), (0, import_react15.useEffect)(
    () => onTokenChange(() => {
      setHasToken(!!getStoredToken()), setTick((v) => v + 1);
    }),
    []
  );
  let onStreamEvent = (0, import_react15.useCallback)((ev) => {
    (ev.type === "indexed" || ev.type === "config") && setTick((v) => v + 1);
  }, []), { connected } = useLiveStream(onStreamEvent, !authRequired);
  (0, import_react15.useEffect)(() => {
    let active = !0;
    return apiGet("/status").then((s) => {
      active && (setStatus(s), setAuthRequired(!1), setAuthError(null));
    }).catch((err) => {
      active && isAuthError(err) && setAuthRequired(!0);
    }), () => {
      active = !1;
    };
  }, [tick]), (0, import_react15.useEffect)(() => {
    let active = !0;
    setLoading(!0), setError(null), setIndexing(!1);
    let endpoint = "/overview";
    if (route.view === "overview") {
      let params = new URLSearchParams();
      ovProject && params.set("project", ovProject), ovExcludeSubagents && params.set("excludeSubagents", "1");
      let qs = params.toString();
      endpoint = qs ? `/overview?${qs}` : "/overview";
    } else if (route.view === "skills")
      endpoint = `/skills?sort=${encodeURIComponent(skillSort)}`;
    else if (route.view === "skill")
      endpoint = `/skill?name=${encodeURIComponent(route.name)}`;
    else if (route.view === "sessions")
      endpoint = "/sessions";
    else if (route.view === "session")
      endpoint = `/session?id=${encodeURIComponent(route.id)}`;
    else if (route.view === "instance")
      endpoint = `/instance?session=${encodeURIComponent(route.sessionId)}&id=${encodeURIComponent(route.instanceId)}`;
    else if (route.view === "compare") {
      let params = new URLSearchParams();
      compareSplitAt && params.set("splitAt", compareSplitAt), compareSkill && params.set("skill", compareSkill);
      let qs = params.toString();
      endpoint = qs ? `/compare?${qs}` : "/compare";
    }
    return apiGet(endpoint).then((res) => {
      active && (setData(res), setAuthRequired(!1), setAuthError(null), setLoading(!1));
    }).catch((err) => {
      active && (isAuthError(err) ? (setAuthRequired(!0), setError(null)) : err?.status === 503 || err?.code === "indexing" ? (setIndexing(!0), setTimeout(() => active && setTick((v) => v + 1), 1500)) : setError(err?.message ?? t("state.error")), setLoading(!1));
    }), () => {
      active = !1;
    };
  }, [route, ovProject, ovExcludeSubagents, skillSort, compareSplitAt, compareSkill, tick, t]), (0, import_react15.useEffect)(() => {
    if (!paletteOpen) return;
    let active = !0;
    return Promise.all([apiGet("/skills").catch(() => ({ rows: [] })), apiGet("/sessions?limit=80").catch(() => ({ rows: [] }))]).then(
      ([sk, se]) => {
        active && setPaletteIndex({ skills: sk.rows ?? [], sessions: se.rows ?? [] });
      }
    ), () => {
      active = !1;
    };
  }, [paletteOpen]);
  async function triggerRefresh(mode = "incremental") {
    try {
      await apiPost("/refresh", { mode }), setTick((v) => v + 1);
    } catch (err) {
      setError(err?.message ?? t("state.error"));
    }
  }
  let topActive = route.view === "skill" ? "skills" : route.view === "session" || route.view === "instance" ? "sessions" : route.view;
  return /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-root" }, /* @__PURE__ */ import_react15.default.createElement("header", { className: "dsr-topbar" }, /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-brand-group" }, /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-title-wrap" }, /* @__PURE__ */ import_react15.default.createElement("h1", { className: "dsr-title" }, t("app.title")), /* @__PURE__ */ import_react15.default.createElement("span", { className: "dsr-version" }, "v1.1.0")), /* @__PURE__ */ import_react15.default.createElement("nav", { className: "dsr-nav", "aria-label": t("nav.title") }, ["overview", "skills", "sessions", "compare"].map((tab) => /* @__PURE__ */ import_react15.default.createElement(
    "button",
    {
      key: tab,
      type: "button",
      className: `dsr-nav-item ${topActive === tab ? "is-active" : ""}`,
      onClick: () => navigate({ view: tab })
    },
    t(`nav.${tab}`)
  )))), /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-actions" }, /* @__PURE__ */ import_react15.default.createElement("span", { className: "dsr-live-pill", title: status?.index?.storage?.engine ?? "node:sqlite" }, /* @__PURE__ */ import_react15.default.createElement("span", { className: `dsr-dot ${indexing ? "is-busy" : connected ? "is-live" : ""}` }), /* @__PURE__ */ import_react15.default.createElement("span", null, indexing ? t("state.indexing") : status?.index?.sessions != null ? `${status.index.sessions} ${t("label.sessions")}` : t("state.live"))), /* @__PURE__ */ import_react15.default.createElement(NativeButton, { onClick: () => setPaletteOpen(!0), title: t("action.quickJump") }, /* @__PURE__ */ import_react15.default.createElement("span", null, t("action.quickJump")), /* @__PURE__ */ import_react15.default.createElement("kbd", { className: "dsr-kbd" }, "\u2318K")), /* @__PURE__ */ import_react15.default.createElement(NativeButton, { onClick: () => void triggerRefresh("incremental") }, t("action.refresh")), /* @__PURE__ */ import_react15.default.createElement(
    "a",
    {
      className: "dsr-btn",
      href: `${API_BASE}/report?format=md&locale=${lang}`,
      download: "dsh-skill-review-report.md",
      style: { textDecoration: "none" },
      onClick: (e) => {
        getStoredToken() && (e.preventDefault(), apiDownload(`/report?format=md&locale=${lang}`, "dsh-skill-review-report.md").catch((err) => {
          isAuthError(err) && setAuthRequired(!0);
        }));
      }
    },
    t("action.exportMd")
  ), /* @__PURE__ */ import_react15.default.createElement(NativeButton, { variant: "ghost", onClick: () => setSettingsOpen(!0) }, t("action.settings")))), /* @__PURE__ */ import_react15.default.createElement("main", { className: "dsr-body" }, /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-container" }, authRequired ? /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-card", style: { maxWidth: 520, margin: "24px auto" } }, /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react15.default.createElement("h3", { className: "dsr-card-title" }, t("auth.requiredTitle"))), /* @__PURE__ */ import_react15.default.createElement("p", { className: "dsr-muted" }, t("auth.requiredHint")), /* @__PURE__ */ import_react15.default.createElement(
    "form",
    {
      className: "dsr-toolbar",
      onSubmit: async (e) => {
        e.preventDefault();
        let candidate = tokenInput.trim();
        if (candidate) {
          setAuthError(null), setStoredToken(candidate);
          try {
            let s = await apiGet("/status");
            setStatus(s), setAuthRequired(!1), setTokenInput(""), setTick((v) => v + 1);
          } catch (err) {
            clearStoredToken(), setAuthError(isAuthError(err) ? t("auth.invalid") : String(err?.message ?? err));
          }
        }
      }
    },
    /* @__PURE__ */ import_react15.default.createElement(
      "input",
      {
        type: "password",
        className: "dsr-input",
        style: { flex: 1, minWidth: 220 },
        placeholder: t("auth.placeholder"),
        value: tokenInput,
        onChange: (e) => setTokenInput(e.target.value),
        autoComplete: "off"
      }
    ),
    /* @__PURE__ */ import_react15.default.createElement(NativeButton, { variant: "primary", type: "submit" }, t("auth.unlock"))
  ), authError && /* @__PURE__ */ import_react15.default.createElement("p", { style: { color: "var(--dsr-danger)", margin: "8px 0 0" } }, authError)) : indexing ? /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react15.default.createElement("p", { className: "dsr-muted" }, t("state.indexing"))) : error ? /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-card-head" }, /* @__PURE__ */ import_react15.default.createElement("strong", { style: { color: "var(--dsr-danger)" } }, t("state.error"), ": ", error), /* @__PURE__ */ import_react15.default.createElement(NativeButton, { onClick: () => setTick((v) => v + 1) }, t("action.reload")))) : loading && !data ? /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-card" }, /* @__PURE__ */ import_react15.default.createElement("p", { className: "dsr-muted" }, t("state.loading"))) : route.view === "overview" ? /* @__PURE__ */ import_react15.default.createElement(
    OverviewView,
    {
      data,
      project: ovProject,
      excludeSubagents: ovExcludeSubagents,
      onFilterChange: (patch) => {
        patch.project !== void 0 && setOvProject(patch.project), patch.excludeSubagents !== void 0 && setOvExcludeSubagents(patch.excludeSubagents);
      },
      onNavigate: navigate,
      lang,
      t
    }
  ) : route.view === "skills" ? /* @__PURE__ */ import_react15.default.createElement(SkillsView, { data, sort: skillSort, onSortChange: setSkillSort, onNavigate: navigate, t }) : route.view === "skill" ? /* @__PURE__ */ import_react15.default.createElement(
    SkillDetailView,
    {
      data,
      onNavigate: navigate,
      onOpenSkillsManager,
      lang,
      t
    }
  ) : route.view === "sessions" ? /* @__PURE__ */ import_react15.default.createElement(SessionsView, { data, onNavigate: navigate, t }) : route.view === "session" ? /* @__PURE__ */ import_react15.default.createElement(SessionDetailView, { data, onNavigate: navigate, onOpenSession, t }) : route.view === "instance" ? /* @__PURE__ */ import_react15.default.createElement(InstanceDetailView, { data, onNavigate: navigate, onOpenSession, t }) : /* @__PURE__ */ import_react15.default.createElement(
    CompareView,
    {
      data,
      splitAt: compareSplitAt,
      skillFilter: compareSkill,
      onApply: (next) => {
        setCompareSplitAt(next.splitAt), setCompareSkill(next.skill);
      },
      onNavigate: navigate,
      t
    }
  ))), /* @__PURE__ */ import_react15.default.createElement(
    CommandPalette,
    {
      open: paletteOpen,
      onClose: () => setPaletteOpen(!1),
      onNavigate: navigate,
      onRefresh: () => void triggerRefresh("incremental"),
      skills: paletteIndex.skills,
      sessions: paletteIndex.sessions,
      t
    }
  ), settingsOpen && /* @__PURE__ */ import_react15.default.createElement(
    "div",
    {
      className: "dsr-backdrop",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": t("action.settings"),
      onClick: (e) => {
        e.target === e.currentTarget && setSettingsOpen(!1);
      }
    },
    /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-modal" }, /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-modal-head" }, /* @__PURE__ */ import_react15.default.createElement("h3", { className: "dsr-card-title" }, t("action.settings")), /* @__PURE__ */ import_react15.default.createElement(NativeButton, { variant: "ghost", onClick: () => setSettingsOpen(!1) }, t("action.close"))), /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-modal-body" }, /* @__PURE__ */ import_react15.default.createElement(BundleConfigCard, { t }), /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-card", style: { marginTop: 6 } }, /* @__PURE__ */ import_react15.default.createElement("h4", { className: "dsr-card-title" }, t("label.indexState")), /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react15.default.createElement(NativeTag, { tone: "neutral" }, t("label.storageEngine"), ": ", status?.index?.storage?.engine ?? "node:sqlite"), /* @__PURE__ */ import_react15.default.createElement(NativeTag, { tone: "neutral" }, t("label.hostLine"), ": ", status?.host?.release ?? "unknown"), /* @__PURE__ */ import_react15.default.createElement(NativeTag, { tone: "neutral" }, t("state.captureWritten"), ": ", status?.capture?.lines ?? 0, " ", t("label.lines"))), /* @__PURE__ */ import_react15.default.createElement("div", { className: "dsr-toolbar" }, /* @__PURE__ */ import_react15.default.createElement(NativeButton, { onClick: () => void triggerRefresh("full") }, t("action.fullRebuild")), /* @__PURE__ */ import_react15.default.createElement(
      "a",
      {
        className: "dsr-btn",
        href: `${API_BASE}/report?format=json`,
        download: "dsh-skill-review-report.json",
        style: { textDecoration: "none" },
        onClick: (e) => {
          getStoredToken() && (e.preventDefault(), apiDownload("/report?format=json", "dsh-skill-review-report.json").catch((err) => {
            isAuthError(err) && setAuthRequired(!0);
          }));
        }
      },
      t("action.exportJson")
    ), /* @__PURE__ */ import_react15.default.createElement(
      "a",
      {
        className: "dsr-btn",
        href: `${API_BASE}/report?format=html&locale=${lang}`,
        download: "dsh-skill-review-report.html",
        style: { textDecoration: "none" },
        onClick: (e) => {
          getStoredToken() && (e.preventDefault(), apiDownload(`/report?format=html&locale=${lang}`, "dsh-skill-review-report.html").catch((err) => {
            isAuthError(err) && setAuthRequired(!0);
          }));
        }
      },
      t("action.exportHtml")
    ), hasToken && /* @__PURE__ */ import_react15.default.createElement(
      NativeButton,
      {
        variant: "ghost",
        onClick: () => {
          clearStoredToken(), setSettingsOpen(!1);
        }
      },
      t("auth.clear")
    )))))
  ));
}

// src/client/surfaces/RightSidebarTab.tsx
var import_react16 = __toESM(require("react"), 1);
function RightSidebarTab(props) {
  let { sessionId, onOpenFullAudit, t } = props, [data, setData] = (0, import_react16.useState)(null), [loading, setLoading] = (0, import_react16.useState)(!1), [authRequired, setAuthRequired] = (0, import_react16.useState)(!1), [tick, setTick] = (0, import_react16.useState)(0), unavail = t("state.unavailable");
  (0, import_react16.useEffect)(() => onTokenChange(() => setTick((v) => v + 1)), []);
  let handleStream = (0, import_react16.useCallback)(
    (ev) => {
      (ev.type === "indexed" || ev.type === "capture" && (!sessionId || ev.data?.sessionId === sessionId)) && setTick((v) => v + 1);
    },
    [sessionId]
  ), { connected } = useLiveStream(handleStream, !authRequired);
  if ((0, import_react16.useEffect)(() => {
    if (!sessionId) {
      setData(null);
      return;
    }
    let active = !0;
    return setLoading(!0), apiGet(`/session?id=${encodeURIComponent(sessionId)}`).then((res) => {
      active && (setData(res), setAuthRequired(!1));
    }).catch((err) => {
      active && (isAuthError(err) && setAuthRequired(!0), setData(null));
    }).finally(() => active && setLoading(!1)), () => {
      active = !1;
    };
  }, [sessionId, tick]), !sessionId)
    return /* @__PURE__ */ import_react16.default.createElement("div", { className: "dsr-root", style: { height: "auto" } }, /* @__PURE__ */ import_react16.default.createElement("div", { className: "dsr-sidebar" }, /* @__PURE__ */ import_react16.default.createElement("p", { className: "dsr-muted" }, t("state.noSessionSelected"))));
  let counts = data?.record?.counts ?? {}, instances = data?.record?.instances ?? [], catalogs = data?.record?.catalogs ?? [], lastCatalog = catalogs.length > 0 ? catalogs[catalogs.length - 1] : null, estTokens = instances.reduce((sum, i) => sum + (i.load?.tokensEst ?? 0), 0);
  return /* @__PURE__ */ import_react16.default.createElement("div", { className: "dsr-root", style: { height: "auto" } }, /* @__PURE__ */ import_react16.default.createElement("div", { className: "dsr-sidebar" }, /* @__PURE__ */ import_react16.default.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } }, /* @__PURE__ */ import_react16.default.createElement("span", { className: "dsr-live-pill" }, /* @__PURE__ */ import_react16.default.createElement("span", { className: `dsr-dot ${connected ? "is-live" : ""}` }), /* @__PURE__ */ import_react16.default.createElement("span", null, t(connected ? "state.live" : "state.offline"))), onOpenFullAudit && /* @__PURE__ */ import_react16.default.createElement(NativeButton, { size: "sm", onClick: () => onOpenFullAudit(sessionId) }, t("nav.title"), " \u2192")), authRequired ? /* @__PURE__ */ import_react16.default.createElement("p", { className: "dsr-muted" }, t("auth.requiredTitle")) : loading && !data ? /* @__PURE__ */ import_react16.default.createElement("p", { className: "dsr-muted" }, t("state.loading")) : data ? /* @__PURE__ */ import_react16.default.createElement(import_react16.default.Fragment, null, /* @__PURE__ */ import_react16.default.createElement("div", { className: "dsr-sidebar-kpis" }, /* @__PURE__ */ import_react16.default.createElement("div", { className: "dsr-mini-kpi" }, /* @__PURE__ */ import_react16.default.createElement("div", { className: "k" }, t("label.loads")), /* @__PURE__ */ import_react16.default.createElement("div", { className: "v" }, formatNumber(counts.loads, unavail))), /* @__PURE__ */ import_react16.default.createElement("div", { className: "dsr-mini-kpi" }, /* @__PURE__ */ import_react16.default.createElement("div", { className: "k" }, t("label.failures")), /* @__PURE__ */ import_react16.default.createElement("div", { className: "v", style: { color: (counts.failures ?? 0) > 0 ? "var(--dsr-danger)" : void 0 } }, formatNumber(counts.failures, unavail))), /* @__PURE__ */ import_react16.default.createElement("div", { className: "dsr-mini-kpi" }, /* @__PURE__ */ import_react16.default.createElement("div", { className: "k" }, t("label.catalogMessages")), /* @__PURE__ */ import_react16.default.createElement("div", { className: "v" }, lastCatalog ? lastCatalog.entries?.length ?? 0 : 0)), /* @__PURE__ */ import_react16.default.createElement("div", { className: "dsr-mini-kpi" }, /* @__PURE__ */ import_react16.default.createElement("div", { className: "k" }, "Tokens (est.)"), /* @__PURE__ */ import_react16.default.createElement("div", { className: "v" }, formatNumber(estTokens, unavail)))), /* @__PURE__ */ import_react16.default.createElement("div", { style: { display: "flex", flexDirection: "column", gap: 6 } }, /* @__PURE__ */ import_react16.default.createElement("div", { style: { fontWeight: 600, fontSize: 12 } }, t("label.instances")), instances.length === 0 ? /* @__PURE__ */ import_react16.default.createElement("p", { className: "dsr-muted" }, t("state.neverLoaded")) : instances.slice(-15).reverse().map((inst) => /* @__PURE__ */ import_react16.default.createElement(
    "div",
    {
      key: inst.id,
      className: "dsr-mini-kpi",
      style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }
    },
    /* @__PURE__ */ import_react16.default.createElement("span", { className: "dsr-mono", style: { overflow: "hidden", textOverflow: "ellipsis" } }, inst.skill),
    /* @__PURE__ */ import_react16.default.createElement("span", { style: { display: "inline-flex", gap: 4 } }, inst.repeat && /* @__PURE__ */ import_react16.default.createElement(NativeTag, { tone: "warn" }, t("badge.duplicate")), /* @__PURE__ */ import_react16.default.createElement(NativeTag, { tone: inst.load?.ok === !1 ? "danger" : inst.load?.ok === !0 ? "success" : "neutral" }, inst.load?.ok === !1 ? t("badge.failure") : inst.load?.ok === !0 ? t("badge.ok") : t("badge.incomplete")))
  )))) : /* @__PURE__ */ import_react16.default.createElement("p", { className: "dsr-muted" }, t("state.empty"))));
}

// src/client/index.tsx
var name = "dsh-skill-review", inject = ["slots", "locale"], STYLE_ID = "dsh-skill-review-precision-styles", MAIN_KEY = "dsh-skill-review", RIGHT_TAB_ID = "dsh-skill-review-live";
function SidebarIcon(props) {
  let size = typeof props?.size == "number" && props.size > 0 ? props.size : 18;
  return /* @__PURE__ */ import_react17.default.createElement("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" }, /* @__PURE__ */ import_react17.default.createElement("rect", { x: "3", y: "13", width: "4", height: "8", rx: "1" }), /* @__PURE__ */ import_react17.default.createElement("rect", { x: "10", y: "9", width: "4", height: "12", rx: "1" }), /* @__PURE__ */ import_react17.default.createElement("rect", { x: "17", y: "4", width: "4", height: "17", rx: "1" }));
}
function mountStyles() {
  if (typeof document > "u") return () => {
  };
  let el = document.getElementById(STYLE_ID);
  return el || (el = document.createElement("style"), el.id = STYLE_ID, el.textContent = PRECISION_CSS, document.head?.appendChild(el)), () => {
    let existing = document.getElementById(STYLE_ID);
    existing && existing.parentNode && existing.parentNode.removeChild(existing);
  };
}
function apply(ctx) {
  let disposed = !1, logger = (() => {
    try {
      return ctx?.logger ?? null;
    } catch {
      return null;
    }
  })(), warn = (msg) => {
    typeof logger?.warn == "function" ? logger.warn(`${MAIN_KEY}: ${msg}`) : console.warn(`${MAIN_KEY}: ${msg}`);
  }, localeService = (() => {
    try {
      return ctx?.locale ?? null;
    } catch {
      return null;
    }
  })(), currentLang = detectLang(localeService), currentT = createTranslator(currentLang), t = (key) => currentT(key), disposers = [], keep = (d) => {
    typeof d == "function" && disposers.push(d);
  };
  try {
    typeof localeService?.register == "function" && keep(localeService.register(MAIN_KEY, DICT));
  } catch (err) {
    warn(`locale.register unavailable: ${err?.message ?? err}`);
  }
  try {
    typeof localeService?.subscribe == "function" ? keep(
      localeService.subscribe(() => {
        disposed || (currentLang = detectLang(localeService), currentT = createTranslator(currentLang));
      })
    ) : typeof ctx?.on == "function" && keep(
      ctx.on("locale/change", (snapshot) => {
        disposed || (currentLang = detectLang(snapshot ?? localeService), currentT = createTranslator(currentLang));
      })
    );
  } catch {
  }
  keep(mountStyles());
  let safeGet = (serviceName) => {
    try {
      return ctx?.get?.(serviceName) ?? ctx?.[serviceName] ?? null;
    } catch {
      return null;
    }
  }, uiWorkspace = safeGet("uiWorkspace"), openSession = typeof uiWorkspace?.openSession == "function" ? (sessionId) => uiWorkspace.openSession(sessionId) : void 0, openMainPanel = (panelKey, hash) => {
    try {
      hash && typeof window < "u" && (window.location.hash = hash);
      let layout = safeGet("layout");
      typeof layout?.selectPanel == "function" ? layout.selectPanel(panelKey) : warn(`layout.selectPanel unavailable for panel "${panelKey}"`);
    } catch (err) {
      warn(`layout.selectPanel("${panelKey}") failed: ${err?.message ?? err}`);
    }
  }, openFullAudit = (sessionId) => {
    openMainPanel(MAIN_KEY, routeToHash({ view: "session", id: sessionId }));
  }, openSkillsManager = (skillName) => {
    openMainPanel("skills-manager", `#/skill/${encodeURIComponent(skillName)}`);
  }, registerSlot = (slotName, factory) => {
    typeof ctx?.slots?.inject == "function" ? keep(ctx.slots.inject(slotName, factory)) : keep(factory());
  };
  if (ctx?.slots && typeof ctx.slots.register == "function") {
    registerSlot("main", () => {
      let disposeSlot = ctx.slots.register(
        { name: "main", key: MAIN_KEY, locale: MAIN_KEY },
        () => import_react17.default.createElement(MainWorkspace, {
          onOpenSession: openSession,
          onOpenSkillsManager: openSkillsManager,
          lang: currentLang,
          t
        })
      );
      return () => {
        try {
          typeof disposeSlot == "function" && disposeSlot();
        } finally {
          try {
            let layout = ctx?.get?.("layout") ?? ctx?.layout ?? null;
            layout?.panelInfo?.getSnapshot?.()?.activePanelId === MAIN_KEY && layout.selectPanel(null);
          } catch {
          }
        }
      };
    }), registerSlot(
      "sidebar.panellist",
      () => ctx.slots.register(
        {
          name: "sidebar.panellist",
          id: MAIN_KEY,
          order: 35,
          label: () => t("nav.title"),
          locale: MAIN_KEY
        },
        (slotProps = {}) => import_react17.default.createElement(SidebarIcon, { size: slotProps.size })
      )
    );
    try {
      registerSlot(
        "plugins.bundle.config",
        () => ctx.slots.register(
          { name: "plugins.bundle.config", key: MAIN_KEY, locale: MAIN_KEY },
          (slotProps = {}) => slotProps?.view === "summary" ? null : import_react17.default.createElement(BundleConfigCard, { t })
        )
      );
    } catch (err) {
      warn(`plugins.bundle.config registration skipped: ${err?.message ?? err}`);
    }
  }
  if (typeof ctx?.inject == "function")
    try {
      let fork = ctx.inject(["sidebarRightTabs"], (subCtx) => {
        let subDisposers = [], track = (d) => {
          typeof d == "function" && subDisposers.push(d);
        };
        try {
          let tabs = subCtx?.sidebarRightTabs;
          tabs && typeof tabs.register == "function" && (track(
            tabs.register({
              id: RIGHT_TAB_ID,
              kind: MAIN_KEY,
              title: () => t("sidebar.title"),
              guide: [
                {
                  id: RIGHT_TAB_ID,
                  order: 30,
                  title: () => t("sidebar.title"),
                  description: () => t("sidebar.guideDesc"),
                  icon: SidebarIcon
                }
              ]
            })
          ), track(
            subCtx.slots.register(
              { name: "sidebar.right.pane.tab", key: RIGHT_TAB_ID, locale: MAIN_KEY },
              (slotProps = {}) => import_react17.default.createElement(RightSidebarTab, {
                sessionId: slotProps?.sessionId ?? null,
                onOpenFullAudit: openFullAudit,
                t
              })
            )
          ), track(
            subCtx.slots.register({ name: "sidebar.right.pane.tab.title", key: RIGHT_TAB_ID }, () => t("sidebar.title"))
          ));
        } catch (err) {
          warn(`right sidebar registration failed: ${err?.message ?? err}`);
          for (let d of subDisposers) d();
        }
        return () => {
          for (let d of subDisposers) d();
        };
      });
      fork && typeof fork.dispose == "function" && keep(() => fork.dispose());
    } catch (err) {
      warn(`sidebarRightTabs injection unavailable: ${err?.message ?? err}`);
    }
  let cleanup = () => {
    disposed = !0;
    for (let d of disposers)
      try {
        d();
      } catch {
      }
    disposers.length = 0;
  };
  return typeof ctx?.effect == "function" && ctx.effect(() => cleanup, `${MAIN_KEY}: client cleanup`), cleanup;
}
var __test__ = {
  DICT,
  CSS: PRECISION_CSS,
  parseHash,
  routeToHash,
  detectLang,
  apiGet,
  apiPost,
  apiDownload,
  getStoredToken,
  setStoredToken,
  clearStoredToken,
  SidebarIcon,
  MainWorkspace,
  RightSidebarTab,
  BundleConfigCard
}, index_default = { name, inject, apply, __test__ };

    return module.exports;
  }
});

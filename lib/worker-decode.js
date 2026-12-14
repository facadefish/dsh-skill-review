/* dsh-skill-review v1.0.1 | MIT | https://github.com/facadefish/dsh-skill-review#readme */

// src/adapters/dsh/worker-decode.ts
import fsp from "node:fs/promises";
import path from "node:path";
import { parentPort } from "node:worker_threads";

// src/adapters/dsh/zstd.ts
import zlib from "node:zlib";
import { StringDecoder } from "node:string_decoder";
import { promisify } from "node:util";
var zstdDecompressAsync = promisify(zlib.zstdDecompress);
var ZSTD_MAGIC = 4247762216;
var ZSTD_SKIPPABLE_MIN = 407710288;
var ZSTD_SKIPPABLE_MAX = 407710303;
function scanZstdFrames(buffer, maxFrames = Number.POSITIVE_INFINITY) {
  const frames = [];
  let offset = 0;
  while (offset < buffer.length) {
    const start = offset;
    if (buffer.length - offset < 4) return { frames, tornStart: start };
    const magic = buffer.readUInt32LE(offset);
    if (magic >= ZSTD_SKIPPABLE_MIN && magic <= ZSTD_SKIPPABLE_MAX) {
      if (buffer.length - offset < 8) return { frames, tornStart: start };
      const skipSize = buffer.readUInt32LE(offset + 4);
      const next = offset + 8 + skipSize;
      if (next > buffer.length) return { frames, tornStart: start };
      offset = next;
      continue;
    }
    if (magic !== ZSTD_MAGIC) {
      throw new Error(`corrupt Zstandard stream: invalid frame magic 0x${magic.toString(16)} at byte ${offset}`);
    }
    offset += 4;
    if (offset >= buffer.length) return { frames, tornStart: start };
    const descriptor = buffer.readUInt8(offset);
    offset += 1;
    if ((descriptor & 24) !== 0) {
      throw new Error(`corrupt Zstandard stream: reserved frame-header bit at byte ${offset - 1}`);
    }
    const contentSizeFlag = descriptor >>> 6;
    const singleSegment = (descriptor & 32) !== 0;
    const checksum = (descriptor & 4) !== 0;
    const dictionaryFlag = descriptor & 3;
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag;
    const contentSizeBytes = contentSizeFlag === 0 ? singleSegment ? 1 : 0 : 1 << contentSizeFlag;
    const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes;
    if (buffer.length - offset < remainingHeaderBytes) return { frames, tornStart: start };
    offset += remainingHeaderBytes;
    for (; ; ) {
      if (buffer.length - offset < 3) return { frames, tornStart: start };
      const blockHeader = buffer.readUIntLE(offset, 3);
      offset += 3;
      const lastBlock = (blockHeader & 1) !== 0;
      const blockType = blockHeader >>> 1 & 3;
      const blockSize = blockHeader >>> 3;
      if (blockType === 3) {
        throw new Error(`corrupt Zstandard stream: reserved block type at byte ${offset - 3}`);
      }
      const payloadBytes = blockType === 1 ? 1 : blockSize;
      if (buffer.length - offset < payloadBytes) return { frames, tornStart: start };
      offset += payloadBytes;
      if (lastBlock) break;
    }
    if (checksum) {
      if (buffer.length - offset < 4) return { frames, tornStart: start };
      offset += 4;
    }
    frames.push({ start, end: offset });
    if (frames.length === maxFrames) return { frames };
  }
  return { frames };
}
function streamDecompressLines(input, onLine) {
  return new Promise((resolve, reject) => {
    const dec = zlib.createZstdDecompress({ chunkSize: 256 * 1024 });
    const utf8 = new StringDecoder("utf8");
    let carry = "";
    dec.on("data", (chunk) => {
      const piece = carry + utf8.write(chunk);
      let start = 0;
      for (let i = 0; i < piece.length; i += 1) {
        if (piece.charCodeAt(i) === 10) {
          if (i > start) onLine(piece.slice(start, i));
          start = i + 1;
        }
      }
      carry = piece.slice(start);
    });
    dec.on("error", reject);
    dec.on("end", () => {
      const tail = carry + utf8.end();
      if (tail.length > 0) onLine(tail);
      resolve();
    });
    dec.end(input);
  });
}
async function streamZstdLinesAsync(buf, onLine) {
  if (buf.length === 0) return { frames: 0, failedFrames: 0, tornRecovered: false };
  const scan = scanZstdFrames(buf);
  let failedFrames = 0;
  let tornRecovered = false;
  if (scan.frames.length > 0) {
    const completeEnd = scan.frames[scan.frames.length - 1].end;
    try {
      await streamDecompressLines(buf.subarray(0, completeEnd), onLine);
    } catch {
      for (const frame of scan.frames) {
        try {
          const plain = await zstdDecompressAsync(buf.subarray(frame.start, frame.end));
          const text = plain.toString("utf8");
          let start = 0;
          for (let i = 0; i <= text.length; i += 1) {
            if (i === text.length || text.charCodeAt(i) === 10) {
              if (i > start) onLine(text.slice(start, i));
              start = i + 1;
            }
          }
        } catch {
          failedFrames += 1;
        }
      }
    }
  }
  if (scan.tornStart !== void 0) {
    try {
      const recovered = await zstdDecompressAsync(buf.subarray(scan.tornStart), {
        finishFlush: zlib.constants.ZSTD_e_flush
      });
      if (recovered && recovered.length > 0) {
        const text = recovered.toString("utf8");
        let start = 0;
        for (let i = 0; i <= text.length; i += 1) {
          if (i === text.length || text.charCodeAt(i) === 10) {
            if (i > start) onLine(text.slice(start, i));
            start = i + 1;
          }
        }
        tornRecovered = true;
      } else {
        failedFrames += 1;
      }
    } catch {
      failedFrames += 1;
    }
  }
  return { frames: scan.frames.length, failedFrames, tornRecovered };
}

// src/schema/telemetry.ts
var INDEX_SCHEMA_VERSION = 6;
var TELEMETRY_JSON_SCHEMA = Object.freeze({
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://github.com/facadefish/dsh-skill-review/schema/telemetry-v1.json",
  title: "Open Skill Telemetry Manifest v1",
  type: "object",
  required: ["schemaVersion", "builtAt", "totals", "sessions", "skills"],
  properties: {
    specVersion: { type: "string" },
    schemaVersion: { type: "integer", minimum: 1 },
    builtAt: { type: "number" },
    captureSince: { type: ["number", "null"] },
    registryHash: { type: ["string", "null"] },
    totals: {
      type: "object",
      required: ["sessions", "skills", "loads", "userLoads", "failures", "completed", "chars", "injectedChars"]
    },
    sessions: { type: "array" },
    skills: { type: "array" }
  }
});

// src/core/text.ts
import crypto from "node:crypto";
function sha256(text) {
  return crypto.createHash("sha256").update(String(text), "utf8").digest("hex");
}
function textOf(message) {
  const parts = message?.content;
  if (!Array.isArray(parts)) return "";
  let out = "";
  for (const part of parts) {
    if (part && typeof part.text === "string") {
      out += part.text;
    }
  }
  return out;
}
function excerpt(text, limit = 200) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit)}\u2026` : clean;
}
var INSTRUCTIONS_OPEN = "<skill_instructions>";
var INSTRUCTIONS_CLOSE = "</skill_instructions>";
var RESOURCES_OPEN = "<skill_resources>";
var RESOURCES_CLOSE = "</skill_resources>";
function extractContent(text) {
  const source = String(text ?? "");
  const open = source.indexOf(INSTRUCTIONS_OPEN);
  const close = source.lastIndexOf(INSTRUCTIONS_CLOSE);
  const body = open >= 0 && close > open ? source.slice(open + INSTRUCTIONS_OPEN.length, close).trim() : source.trim();
  const resOpen = source.indexOf(RESOURCES_OPEN);
  const resClose = source.indexOf(RESOURCES_CLOSE);
  const resources = resOpen >= 0 && resClose > resOpen ? source.slice(resOpen + RESOURCES_OPEN.length, resClose) : "";
  return {
    body,
    chars: source.length,
    hash: sha256(body.length > 0 ? body : source),
    resourceBase: resourceBaseOf(resources, source),
    version: versionOf(body)
  };
}
function resourceBaseOf(resourcesText, fullText = "") {
  const dirMatch = /Base directory for this skill:\s*(.+)/.exec(resourcesText);
  if (dirMatch) return { kind: "directory", path: dirMatch[1].trim() };
  const providerMatch = /managed by provider\s+"([^"]+)"/.exec(resourcesText);
  if (providerMatch) return { kind: "opaque", description: providerMatch[1] };
  const urlMatch = /https?:\/\/[^\s)>\]`]+/.exec(resourcesText || fullText);
  if (urlMatch) return { kind: "url", url: urlMatch[0] };
  return null;
}
function versionOf(body) {
  const head = String(body ?? "").slice(0, 4096);
  const match = /^\s*version:\s*([^\s#]+)\s*$/m.exec(head);
  return match ? match[1] : null;
}

// src/core/catalog.ts
function catalogDigest(entries) {
  const rows = entries.map((entry) => `${entry.name}\0${entry.description ?? ""}`).sort();
  return sha256(rows.join("\n"));
}
function effectiveCatalogEntries(catalogs, options = {}) {
  const sorted = [...catalogs ?? []].sort((a, b) => a.seq - b.seq);
  let entries = options.seed ? new Map(options.seed) : /* @__PURE__ */ new Map();
  let active = options.seed ? { seq: -1, time: null, entries } : null;
  let sawAny = false;
  for (const row of sorted) {
    if (options.upToSeq !== void 0 && row.seq > options.upToSeq) break;
    sawAny = true;
    if (!active || row.update === true) entries = /* @__PURE__ */ new Map();
    for (const entry of row.entries ?? []) entries.set(entry.name, entry);
    active = { seq: row.seq, time: row.time ?? null, entries };
  }
  if (!sawAny || !active) return null;
  const list = [...active.entries.values()];
  return {
    seq: active.seq,
    time: active.time,
    hash: catalogDigest(list),
    entries: list,
    map: active.entries
  };
}
function catalogAt(catalogs, compactions, seq, skillName) {
  const active = effectiveCatalogEntries(catalogs, { upToSeq: seq - 1 });
  if (!active) return { status: "outside-catalog", catalogSeq: null, catalogHash: null };
  const catalogSeq = active.seq;
  const catalogHash = active.hash;
  const shadowed = (compactions ?? []).some(
    (row) => row.seq < seq && Array.isArray(row.shadowed) && row.shadowed.includes(catalogSeq)
  );
  const status = shadowed ? "unobservable" : active.map.has(skillName) ? "in-catalog" : "outside-catalog";
  return { status, catalogSeq, catalogHash };
}

// src/core/instances.ts
function joinSkillPath(dir) {
  if (!dir) return null;
  return /\.(md|markdown)$/i.test(dir) ? dir : `${dir.replace(/[\\/]+$/, "")}/SKILL.md`;
}
function dedupe(list) {
  return [...new Set(list.filter(Boolean))];
}
function countInstances(instances = []) {
  return {
    loads: instances.filter((row) => row.trigger?.kind !== "user").length,
    userLoads: instances.filter((row) => row.trigger?.kind === "user").length,
    completed: instances.filter((row) => typeof row.load?.ok === "boolean").length,
    failures: instances.filter((row) => row.load?.ok === false).length,
    duplicates: instances.filter((row) => row.repeat === true).length,
    outsideCatalogLoads: instances.filter((row) => row.catalog?.status === "outside-catalog").length
  };
}
function buildInstances(input) {
  const {
    loads,
    results,
    invocations,
    plans,
    todoWrites,
    assistant,
    users,
    workspace,
    turns,
    compactions,
    toolCalls,
    catalogs = []
  } = input;
  const instances = [];
  const resultByCall = /* @__PURE__ */ new Map();
  for (const result of results) {
    if (result.callId && !resultByCall.has(String(result.callId))) {
      resultByCall.set(String(result.callId), result);
    }
  }
  const stateAt = (seq) => {
    let planMode = null;
    for (const plan of plans) if (plan.seq <= seq) planMode = plan.active;
    let todos = [];
    for (const write of todoWrites) if (write.seq <= seq) todos = write.todos;
    return { planMode, todos };
  };
  const lastBefore = (list, seq, predicate = () => true) => {
    let found = null;
    for (const row of list) if (row.seq < seq && predicate(row)) found = row;
    return found;
  };
  const turnEndOf = (turn) => turn === null ? null : turns.get(turn)?.endSeq ?? null;
  const make = (trigger, result) => {
    const startSeq = result?.seq ?? trigger.seq;
    const turn = trigger.turn ?? null;
    const endSeq = turnEndOf(turn);
    const inWindow = (seq) => seq > startSeq && (endSeq === null || seq <= endSeq);
    const assistantAfter = assistant.filter((a) => inWindow(a.seq));
    const toolsAfter = toolCalls.filter((c) => inWindow(c.seq)).map((c) => c.name);
    const filesAfter = [];
    for (const change of workspace) {
      if (inWindow(change.seq)) filesAfter.push(...change.files.map((file) => file.display || file.path));
    }
    const nextAssistant = assistantAfter.find((a) => a.text.trim().length > 0) ?? null;
    const shadowed = compactions.find((c) => Array.isArray(c.shadowed) && c.shadowed.includes(startSeq));
    const moment = stateAt(trigger.seq);
    const userMsg = lastBefore(users, trigger.seq);
    const assistMsg = lastBefore(assistant, trigger.seq, (a) => a.text.trim().length > 0);
    const hasText = assistantAfter.some((a) => a.text.trim().length > 0);
    return {
      id: `i-${trigger.seq}`,
      skill: trigger.name,
      trigger: {
        kind: trigger.kind,
        callId: trigger.callId ?? null,
        args: trigger.args ?? null,
        seq: trigger.seq,
        time: trigger.time ?? null,
        turn,
        step: trigger.step ?? null,
        userSeq: userMsg?.seq ?? null,
        assistantSeq: assistMsg?.seq ?? null
      },
      catalog: catalogAt(catalogs, compactions, trigger.seq, trigger.name),
      load: result ? {
        seq: trigger.seq,
        resultSeq: result.seq,
        ok: result.ok,
        error: result.error,
        ms: result.ms,
        chars: result.chars,
        tokensEst: null,
        contentHash: result.contentHash,
        version: result.version,
        resourceBase: result.resourceBase,
        source: null,
        provider: null,
        path: result.resourceBase?.kind === "directory" ? joinSkillPath(result.resourceBase.path) : null,
        emptyContent: result.emptyContent,
        tier: "direct"
      } : {
        seq: trigger.seq,
        resultSeq: null,
        ok: null,
        error: null,
        ms: null,
        chars: null,
        tokensEst: null,
        contentHash: null,
        version: null,
        resourceBase: null,
        source: null,
        provider: null,
        path: null,
        emptyContent: false,
        tier: "direct"
      },
      moment: {
        turn,
        step: trigger.step ?? null,
        planMode: moment.planMode,
        todos: moment.todos,
        userText: userMsg ? excerpt(userMsg.text, 400) : trigger.kind === "user" ? excerpt(trigger.text, 400) : "",
        assistantText: assistMsg ? excerpt(assistMsg.text, 400) : ""
      },
      impact: {
        window: { fromSeq: startSeq, toSeq: endSeq },
        nextAssistantSeq: nextAssistant?.seq ?? null,
        assistantExcerpt: nextAssistant ? excerpt(nextAssistant.text, 240) : "",
        toolsAfter,
        files: dedupe(filesAfter),
        carryOver: [],
        compactedAt: shadowed ? shadowed.seq : null
      },
      activity: !result ? "pending" : result.error ? "failed" : hasText || toolsAfter.length > 0 ? "visible" : "no-activity",
      notes: []
    };
  };
  for (const load of loads) {
    const result = load.callId ? resultByCall.get(String(load.callId)) ?? null : null;
    instances.push(make({ ...load, kind: "model" }, result));
  }
  for (const invoke of invocations) {
    const content = extractContent(invoke.text);
    const pseudo = {
      seq: invoke.seq,
      time: invoke.time,
      turn: invoke.turn,
      step: invoke.step,
      callId: null,
      skill: invoke.name,
      ok: true,
      error: null,
      chars: String(invoke.text ?? "").length,
      body: content.body,
      contentHash: content.hash,
      resourceBase: content.resourceBase,
      version: content.version,
      emptyContent: content.body.length < 20,
      ms: null,
      fromUser: true
    };
    instances.push(make({ ...invoke, kind: "user", text: invoke.text }, pseudo));
  }
  instances.sort((a, b) => a.trigger.seq - b.trigger.seq);
  for (const instance of instances) {
    const turn = instance.trigger.turn;
    if (turn === null) continue;
    const next = turn + 1;
    const boundaries = instances.filter((other) => other.trigger.turn === next).map((other) => other.trigger.seq);
    const boundary = boundaries.length > 0 ? Math.min(...boundaries) : Number.POSITIVE_INFINITY;
    instance.impact.carryOver = toolCalls.filter((call) => call.turn === next && call.seq < boundary).map((call) => call.name).slice(0, 16);
  }
  const bySkill = /* @__PURE__ */ new Map();
  for (const instance of instances) {
    const rows = bySkill.get(instance.skill) ?? [];
    rows.push(instance);
    bySkill.set(instance.skill, rows);
  }
  for (const [, rows] of bySkill) {
    rows.forEach((instance, index) => {
      instance.ordinal = index + 1;
      instance.repeat = index > 0;
      const prior = rows.slice(0, index).filter((row) => row.load.contentHash && row.load.contentHash === instance.load.contentHash);
      instance.sameContentAs = prior.length > 0 ? prior[prior.length - 1].id : null;
      instance.injectionDuplicate = prior.length > 0;
      if (instance.repeat) instance.notes.push(`\u540C\u4F1A\u8BDD\u7B2C ${index + 1} \u6B21\u52A0\u8F7D`);
      if (instance.injectionDuplicate) instance.notes.push("\u540C\u54C8\u5E0C\u5185\u5BB9\u518D\u6B21\u6CE8\u5165");
      if (instance.load.emptyContent) instance.notes.push("\u6B63\u6587\u4E3A\u7A7A");
      if (instance.impact.compactedAt) instance.notes.push("\u6CE8\u5165\u540E\u88AB\u538B\u7F29");
    });
  }
  return instances;
}
function blankRanges(turns, instances) {
  const active = new Set(instances.map((i) => i.trigger.turn).filter((t) => t !== null));
  const ranges = [];
  let open = null;
  for (const turn of turns) {
    if (active.has(turn.turn)) {
      if (open) {
        ranges.push(open);
        open = null;
      }
      continue;
    }
    if (!open) open = { fromTurn: turn.turn, toTurn: turn.turn, fromSeq: turn.startSeq, toSeq: turn.endSeq, turns: 0 };
    open.toTurn = turn.turn;
    open.toSeq = turn.endSeq ?? open.toSeq;
    open.turns += 1;
  }
  if (open) ranges.push(open);
  return ranges;
}
function buildTimeline(input) {
  const { catalogs, invocations, results, compactions, workspace, instances } = input;
  const rows = [];
  catalogs.forEach((catalog, index) => {
    rows.push({
      seq: catalog.seq,
      time: catalog.time,
      turn: catalog.turn,
      step: catalog.step,
      type: "catalog",
      label: `\u76EE\u5F55 v${index + 1}\uFF08${catalog.entries.length} \u9879${catalog.update ? "\uFF0C\u6574\u8868\u66FF\u6362" : ""}\uFF09`,
      detail: { entries: catalog.entries.length, chars: catalog.chars, hash: catalog.hash }
    });
  });
  for (const instance of instances) {
    rows.push({
      seq: instance.trigger.seq,
      time: instance.trigger.time,
      turn: instance.trigger.turn,
      step: instance.trigger.step,
      type: instance.trigger.kind === "user" ? "invoke" : "load",
      skill: instance.skill,
      instanceId: instance.id,
      label: `${instance.skill} \xB7 ${instance.trigger.kind === "user" ? "\u7528\u6237\u8C03\u7528" : "\u6A21\u578B\u89E6\u53D1"}${instance.repeat ? " \xB7 \u91CD\u590D" : ""}`,
      detail: { ok: instance.load.ok, chars: instance.load.chars, hash: instance.load.contentHash }
    });
    if (instance.load.resultSeq !== null) {
      rows.push({
        seq: instance.load.resultSeq,
        time: results.find((r) => r.seq === instance.load.resultSeq)?.time ?? null,
        turn: instance.trigger.turn,
        step: instance.trigger.step,
        type: "result",
        skill: instance.skill,
        instanceId: instance.id,
        label: `${instance.skill} \xB7 ${instance.load.ok ? "\u8F7D\u5165\u5B8C\u6210" : "\u8F7D\u5165\u5931\u8D25"}`,
        detail: { chars: instance.load.chars }
      });
    }
  }
  for (const compact of compactions) {
    rows.push({
      seq: compact.seq,
      time: compact.time,
      turn: compact.turn,
      step: null,
      type: "compact",
      label: `${compact.kind === "summary" ? "\u538B\u7F29\u6458\u8981" : "\u88C1\u526A"}\uFF08${compact.shadowed.length} \u6761\u4E8B\u4EF6\uFF09`,
      detail: { shadowed: compact.shadowed.length, tokens: compact.shadowedTokens }
    });
  }
  for (const change of workspace) {
    rows.push({
      seq: change.seq,
      time: change.time,
      turn: change.turn,
      step: null,
      type: "files",
      label: `\u6587\u4EF6\u53D8\u5316 ${change.files.length} \u4E2A`,
      detail: { files: change.files.slice(0, 20) }
    });
  }
  for (const invoke of invocations) {
    if (!instances.some((i) => i.trigger.kind === "user" && i.trigger.seq === invoke.seq)) {
      rows.push({
        seq: invoke.seq,
        time: invoke.time ?? null,
        turn: invoke.turn ?? null,
        step: invoke.step ?? null,
        type: "invoke",
        skill: invoke.name,
        label: `${invoke.name} \xB7 \u7528\u6237\u8C03\u7528`,
        detail: {}
      });
    }
  }
  rows.sort((a, b) => a.seq - b.seq);
  return rows;
}

// src/core/parse.ts
var EMPTY_COUNTS = Object.freeze({
  events: 0,
  turns: 0,
  catalogMessages: 0,
  catalogChars: 0,
  loads: 0,
  userLoads: 0,
  completed: 0,
  failures: 0,
  duplicates: 0,
  outsideCatalogLoads: 0
});
function projectOf(cwd) {
  if (!cwd || typeof cwd !== "string") return "\u672A\u547D\u540D\u9879\u76EE";
  const parts = cwd.split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : "\u672A\u547D\u540D\u9879\u76EE";
}
function skillNameFromArguments(arg) {
  let value = typeof arg === "string" ? arg : arg?.name;
  if (typeof value === "string" && value.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(value);
      value = parsed.name ?? value;
    } catch {
    }
  }
  return value == null ? "?" : String(value);
}
function interpretSkillArguments(arg) {
  const raw = typeof arg === "string" ? arg : JSON.stringify(arg ?? {});
  const name = skillNameFromArguments(arg);
  const looksPath = typeof name === "string" && /[\\/].*\.md$/i.test(name);
  return { name, form: looksPath ? "path" : "name", raw };
}
function turnOf(event) {
  const v = event?.data?.turn ?? event?.turn ?? null;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function stepOf(event) {
  const v = event?.data?.step ?? event?.step ?? null;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function analyzeSession(header, events, meta = {}) {
  const sessionId = String(header?.id ?? "unknown");
  const cwd = String(header?.cwd ?? "");
  const isSubagent = header?.origin === "subagent" || (Number(header?.delegationDepth) || 0) > 0;
  const catalogs = [];
  const invocations = [];
  const loads = [];
  const results = [];
  const compactions = [];
  const workspace = [];
  const plans = [];
  const todoWrites = [];
  const assistant = [];
  const users = [];
  const titleEvents = [];
  const toolCalls = [];
  let turnStarts = 0;
  let lastTime = typeof header?.createdAt === "number" ? header.createdAt : null;
  const turns = /* @__PURE__ */ new Map();
  let catalogChars = 0;
  let nonSessionEvents = 0;
  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    const type = event.type;
    if (type === "session") continue;
    nonSessionEvents += 1;
    const time = typeof event.time === "number" ? event.time : null;
    if (time !== null) lastTime = time;
    if (type === "turn/start") {
      turnStarts += 1;
      const turn = turnOf(event);
      if (turn !== null) {
        turns.set(turn, { turn, startSeq: event.seq, startTime: time, endSeq: null, endTime: null, steps: 0, skills: [] });
      }
    } else if (type === "step/start") {
      const turn = turnOf(event);
      if (turn !== null) {
        const row = turns.get(turn) ?? { turn, startSeq: event.seq, startTime: time, endSeq: null, endTime: null, steps: 0, skills: [] };
        row.steps += 1;
        turns.set(turn, row);
      }
    } else if (type === "turn/end") {
      const turn = turnOf(event);
      if (turn !== null) {
        const row = turns.get(turn) ?? { turn, startSeq: event.seq, startTime: null, endSeq: null, endTime: null, steps: 0, skills: [] };
        turns.set(turn, { ...row, endSeq: event.seq, endTime: time });
      }
    } else if (type === "user/message") {
      const source = event.data?.source;
      const text = textOf(event.data);
      if (source?.kind === "skill-catalog") {
        const entries = Array.isArray(source.entries) ? source.entries.map((x) => ({ name: String(x?.name ?? ""), description: String(x?.description ?? "") })) : [];
        catalogChars += text.length;
        catalogs.push({
          seq: event.seq,
          time,
          turn: turnOf(event),
          step: stepOf(event),
          update: source.update === true,
          entries,
          chars: text.length,
          hash: catalogDigest(entries),
          form: source.form ?? null,
          provider: source.provider ?? null
        });
      } else if (source?.kind === "skill-invocation") {
        invocations.push({
          seq: event.seq,
          time,
          turn: turnOf(event),
          step: stepOf(event),
          name: String(source.name ?? "?"),
          form: source.form ?? null,
          chars: text.length,
          text
        });
      } else if (text.length > 0 && (source?.kind === void 0 || source.kind === "user")) {
        users.push({ seq: event.seq, time, turn: turnOf(event), step: stepOf(event), text });
      }
    } else if (type === "tool/call") {
      const data = event.data ?? {};
      const turn = turnOf(event);
      const step = stepOf(event);
      if (typeof data.name === "string" && data.name.length > 0) {
        toolCalls.push({ seq: event.seq, time, turn, step, name: data.name });
      }
      if (data.name === "skill") {
        const ref = interpretSkillArguments(data.arguments);
        loads.push({
          seq: event.seq,
          time,
          turn,
          step,
          callId: data.callId ?? null,
          name: ref.name,
          ref,
          args: ref.raw
        });
        const row = turn !== null ? turns.get(turn) : void 0;
        if (row && !row.skills.includes(ref.name)) row.skills.push(ref.name);
      }
    } else if (type === "tool/result") {
      const data = event.data ?? {};
      const callId = data.message?.source?.callId ?? null;
      const call = callId === null ? null : loads.find((l) => l.callId === callId);
      const text = textOf(data.message);
      const error = data.error === void 0 ? null : {
        name: data.error?.name ?? null,
        code: data.error?.code ?? null,
        reason: String(data.error?.reason ?? data.error?.message ?? data.error ?? "")
      };
      if (call) {
        const content = extractContent(text);
        results.push({
          seq: event.seq,
          time,
          turn: turnOf(event),
          step: stepOf(event),
          callId,
          skill: call?.name ?? "?",
          ok: !error,
          error,
          chars: text.length,
          text,
          body: content.body,
          contentHash: content.hash,
          resourceBase: content.resourceBase,
          version: content.version,
          emptyContent: content.body.length < 20,
          ms: typeof time === "number" && typeof call.time === "number" ? time - call.time : null
        });
      }
    } else if (type === "assistant/message") {
      const data = event.data ?? {};
      const text = textOf(data.message);
      assistant.push({ seq: event.seq, time, turn: turnOf(event), step: stepOf(event), text });
    } else if (type === "plan/mode") {
      plans.push({ seq: event.seq, time, turn: turnOf(event), active: Boolean(event.data?.active) });
    } else if (type === "todo/write") {
      const todos = Array.isArray(event.data?.todos) ? event.data.todos.map((t) => ({ content: String(t?.content ?? ""), status: String(t?.status ?? "") })) : [];
      todoWrites.push({ seq: event.seq, time, turn: turnOf(event), todos });
    } else if (type === "compaction/summary" || type === "compaction/prune") {
      compactions.push({
        seq: event.seq,
        time,
        turn: turnOf(event),
        kind: type === "compaction/summary" ? "summary" : "prune",
        shadowed: Array.isArray(event.data?.shadowedSeqs) ? event.data.shadowedSeqs : [],
        shadowedTokens: typeof event.data?.shadowedTokenCount === "number" ? event.data.shadowedTokenCount : null
      });
    } else if (type === "workspace/changes") {
      const files = Array.isArray(event.data?.files) ? event.data.files.map((file) => {
        if (typeof file === "string") return { path: file, display: file };
        const value = file ?? {};
        const at = String(value.path ?? value.display ?? "");
        return { path: at, display: String(value.display ?? at) };
      }).filter((file) => file.path.length > 0) : [];
      workspace.push({
        seq: event.seq,
        time,
        turn: turnOf(event),
        files,
        total: typeof event.data?.total === "number" ? event.data.total : files.length,
        added: typeof event.data?.added === "number" ? event.data.added : null,
        deleted: typeof event.data?.deleted === "number" ? event.data.deleted : null
      });
    } else if (type === "session/title") {
      const title2 = event.data?.title;
      if (typeof title2 === "string" && title2.trim()) {
        titleEvents.push({ seq: event.seq, time, title: title2.trim(), source: event.data?.source ?? null });
      }
    }
  }
  const instances = buildInstances({
    loads,
    results,
    invocations,
    plans,
    todoWrites,
    assistant,
    users,
    workspace,
    turns,
    compactions,
    toolCalls,
    catalogs
  });
  const counts = countInstances(instances);
  const title = titleEvents.length > 0 ? titleEvents[titleEvents.length - 1].title : null;
  const turnList = [...turns.values()].sort((a, b) => (a.turn ?? 0) - (b.turn ?? 0));
  const blanks = blankRanges(turnList, instances);
  const timeline = buildTimeline({ catalogs, invocations, loads, results, compactions, workspace, instances });
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    session: {
      id: sessionId,
      title,
      cwd,
      project: projectOf(cwd),
      createdAt: typeof header?.createdAt === "number" ? header.createdAt : null,
      updatedAt: lastTime,
      origin: header?.origin ?? null,
      parent: header?.parentSession ?? null,
      depth: Number(header?.delegationDepth) || 0,
      agentPreset: header?.agentPreset ?? null,
      isSeeded: Boolean(header?.isSeeded),
      subagent: isSubagent,
      harness: meta.harness ?? "dsh"
    },
    revision: {
      mtimeMs: meta.mtimeMs ?? null,
      sizeBytes: meta.sizeBytes ?? null
    },
    counts: {
      events: nonSessionEvents,
      turns: turnStarts,
      catalogMessages: catalogs.length,
      catalogChars,
      loads: counts.loads,
      userLoads: counts.userLoads,
      completed: counts.completed,
      failures: counts.failures,
      duplicates: counts.duplicates,
      outsideCatalogLoads: counts.outsideCatalogLoads
    },
    catalogs,
    invocations,
    loads,
    results,
    instances,
    timeline,
    turns: turnList,
    blanks,
    compactions,
    workspace
  };
}

// src/core/record.ts
function slimRecord(record, options = {}) {
  const estimate = options.estimateTokens;
  const instances = (record.instances ?? []).map((instance) => {
    const text = options.textOfInstance?.(instance) ?? "";
    let tokensEst = null;
    if (typeof estimate === "function" && text.length > 0) {
      try {
        const value = estimate(text);
        tokensEst = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
      } catch {
        tokensEst = null;
      }
    }
    if (tokensEst == null && typeof instance?.load?.chars === "number" && instance.load.chars > 0) {
      tokensEst = Math.ceil(instance.load.chars / 4);
    }
    return { ...instance, load: { ...instance.load, tokensEst } };
  });
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    session: record.session,
    revision: record.revision,
    counts: record.counts,
    catalogs: record.catalogs,
    invocations: (record.invocations ?? []).map(({ text: _text, ...rest }) => rest),
    loads: (record.loads ?? []).map((load) => ({
      ...load,
      args: typeof load.args === "string" && load.args.length > 400 ? `${load.args.slice(0, 400)}\u2026` : load.args
    })),
    results: (record.results ?? []).map(({ text: _text, body: _body, ...rest }) => rest),
    instances,
    timeline: record.timeline,
    turns: record.turns,
    blanks: record.blanks,
    compactions: record.compactions,
    workspace: record.workspace,
    capture: record.capture ?? { coverage: null },
    unreadable: record.unreadable ?? null,
    notes: record.notes
  };
}

// src/adapters/dsh/worker-decode.ts
function projectEventForAnalysis(parsed, skillCallIds) {
  const type = parsed.type;
  if (type === "tool/call") {
    const data = parsed.data;
    if (data?.name === "skill") {
      if (data.callId != null) skillCallIds.add(String(data.callId));
      return parsed;
    }
    return {
      type,
      seq: parsed.seq,
      time: parsed.time,
      data: { name: data?.name, turn: data?.turn, step: data?.step }
    };
  }
  if (type === "tool/result") {
    const callId = parsed.data?.message?.source?.callId;
    if (callId != null && skillCallIds.has(String(callId))) {
      return parsed;
    }
    return { type, seq: parsed.seq, time: parsed.time };
  }
  if (type === "assistant/message") {
    const content = parsed.data?.message?.content;
    if (Array.isArray(content)) {
      let text = "";
      for (const part of content) {
        if (part && typeof part === "object" && typeof part.text === "string" && text.length < 1024) {
          text += (text ? "\n" : "") + part.text.slice(0, 1024 - text.length);
        }
      }
      return {
        type,
        seq: parsed.seq,
        time: parsed.time,
        data: { turn: parsed.data?.turn, step: parsed.data?.step, message: { content: text ? [{ type: "text", text }] : [] } }
      };
    }
    return parsed;
  }
  if (type === "user/message") {
    const kind = parsed.data?.source?.kind;
    if (kind === "skill-catalog" || kind === "skill-invocation") return parsed;
    if (kind === void 0 || kind === "user") {
      const content = parsed.data?.content;
      if (Array.isArray(content)) {
        let text = "";
        for (const part of content) {
          if (part && typeof part === "object" && typeof part.text === "string" && text.length < 1024) {
            text += (text ? "\n" : "") + part.text.slice(0, 1024 - text.length);
          }
        }
        return {
          type,
          seq: parsed.seq,
          time: parsed.time,
          data: { turn: parsed.data?.turn, step: parsed.data?.step, source: parsed.data?.source, content: text ? [{ type: "text", text }] : [] }
        };
      }
    }
    return { type, seq: parsed.seq, time: parsed.time };
  }
  return parsed;
}
async function readProjectedLogAsync(file) {
  let buf;
  try {
    buf = await fsp.readFile(file);
  } catch (err) {
    return { header: {}, events: [], badLines: 0, frames: 0, failedFrames: 0, error: `read: ${err?.message ?? err}` };
  }
  let header = null;
  const events = [];
  const skillCallIds = /* @__PURE__ */ new Set();
  let badLines = 0;
  const consumeLine = (rawLine) => {
    if (rawLine.trim().length === 0) return;
    try {
      const parsed = JSON.parse(rawLine);
      if (!parsed || typeof parsed !== "object") return;
      if (parsed.type === "session" && header === null) {
        header = parsed;
        return;
      }
      events.push(projectEventForAnalysis(parsed, skillCallIds));
    } catch {
      badLines += 1;
    }
  };
  if (!file.endsWith(".zstd")) {
    const text = buf.toString("utf8");
    let start = 0;
    for (let i = 0; i <= text.length; i += 1) {
      if (i === text.length || text.charCodeAt(i) === 10) {
        if (i > start) consumeLine(text.slice(start, i));
        start = i + 1;
      }
    }
    return { header: header ?? { id: path.basename(path.dirname(file)), version: null }, events, badLines, frames: 1, failedFrames: 0, error: null };
  }
  try {
    const meta = await streamZstdLinesAsync(buf, consumeLine);
    return {
      header: header ?? { id: path.basename(path.dirname(file)), version: null },
      events,
      badLines,
      frames: meta.frames,
      failedFrames: meta.failedFrames,
      error: null
    };
  } catch (err) {
    return { header: {}, events: [], badLines, frames: 0, failedFrames: 0, error: `zstd: ${err?.message ?? err}` };
  }
}
if (parentPort) {
  parentPort.on("message", async (msg) => {
    const results = [];
    for (const item of msg.jobs) {
      const read = await readProjectedLogAsync(item.file);
      if (read.error) {
        results.push({
          id: item.id,
          error: read.error,
          frames: read.frames,
          failedFrames: read.failedFrames,
          badLines: read.badLines,
          record: {
            schemaVersion: INDEX_SCHEMA_VERSION,
            session: {
              id: item.id,
              title: null,
              cwd: "",
              project: "\u672A\u547D\u540D\u9879\u76EE",
              createdAt: null,
              updatedAt: item.mtimeMs,
              origin: null,
              parent: null,
              depth: 0,
              agentPreset: null,
              isSeeded: false,
              subagent: false,
              harness: "dsh"
            },
            revision: { mtimeMs: item.mtimeMs, sizeBytes: item.sizeBytes },
            counts: { ...EMPTY_COUNTS },
            catalogs: [],
            invocations: [],
            loads: [],
            results: [],
            instances: [],
            timeline: [],
            turns: [],
            blanks: [],
            compactions: [],
            workspace: [],
            capture: { coverage: null },
            unreadable: read.error
          }
        });
        continue;
      }
      const analyzed = analyzeSession(read.header, read.events, {
        mtimeMs: item.mtimeMs,
        sizeBytes: item.sizeBytes,
        harness: "dsh"
      });
      const slim = slimRecord(analyzed);
      results.push({
        id: item.id,
        error: null,
        frames: read.frames,
        failedFrames: read.failedFrames,
        badLines: read.badLines,
        record: slim
      });
    }
    parentPort.postMessage({ taskId: msg.taskId, results });
  });
}

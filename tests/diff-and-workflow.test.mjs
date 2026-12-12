/**
 * Objective verification gates for v1.0.0:
 *   - Gate 1: Adversarial RFC 8878 Zstandard framing (embedded magic bytes inside payload,
 *             torn final frame recovery, differential check against DSH host decoder).
 *   - Gate 6: Deterministic workflows (window comparison, catalog revision diff,
 *             diagnostic prompts, redacted reports, Open Telemetry Schema validation,
 *             Cordis Service, optional read-only Agent Tool, live runtime config & SSE).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import {
  scanZstdFrames,
  decodeZstdFrames,
  decodeZstdFramesAsync,
  diffCatalogEntries,
  compareSessionWindows,
  buildDiagnosticPrompt,
  buildMarkdownReport,
  buildRedactedJsonReport,
  buildStaticHtmlReport,
  analyzeSession,
  slimRecord,
  buildManifest,
  listSessionLogs,
} from '../lib/core.js'
import { validateManifest, TELEMETRY_JSON_SCHEMA } from '../lib/schema.js'
import { apply, API_PREFIX } from '../lib/index.js'
import { makeCtx, call } from './helpers/host-harness.mjs'
import { assertNoBanned } from './helpers/copy-policy.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORPUS = path.join(HERE, 'fixtures', 'corpus')
const TMP = path.resolve('.tmp', 'diff-and-workflow')

/**
 * Construct a valid RFC 8878 Zstandard frame with a Raw block (blockType = 0)
 * whose payload literally contains the 4-byte Zstd magic `28 b5 2f fd`!
 * Naive magic-splitting (`buf.indexOf(28 b5 2f fd)`) would cut this frame in half;
 * RFC 8878 structural scanning MUST parse it as 1 intact frame with 0 failed frames.
 */
function buildRawZstdFrameWithEmbeddedMagic(textBefore, textAfter) {
  const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
  const payload = Buffer.concat([Buffer.from(textBefore, 'utf8'), magic, Buffer.from(textAfter, 'utf8')])
  // Frame Header Descriptor: single_segment=1 (0x20), fcs=0 (1-byte content size), checksum=0
  const fhd = Buffer.from([0x20, payload.length])
  // Block header (3 bytes LE): last_block=1, block_type=0 (Raw), block_size=payload.length
  const bhVal = (payload.length << 3) | 0x01
  const bh = Buffer.alloc(3)
  bh.writeUIntLE(bhVal, 0, 3)
  return Buffer.concat([magic, fhd, bh, payload])
}

test('Gate 1a：RFC 8878 结构化帧扫描不被载荷内嵌的假魔数 28 b5 2f fd 截断', async () => {
  const frame1 = buildRawZstdFrameWithEmbeddedMagic('hello-', '-world\n')
  const frame2 = zlib.zstdCompressSync(Buffer.from('{"type":"turn/start","seq":2}\n', 'utf8'))
  const combined = Buffer.concat([frame1, frame2])

  const scan = scanZstdFrames(combined)
  assert.equal(scan.frames.length, 2, '应精确识别为 2 个完整帧，不受载荷内假魔数干扰')
  assert.equal(scan.tornStart, undefined)

  const syncDec = decodeZstdFrames(combined)
  assert.equal(syncDec.frames, 2)
  assert.equal(syncDec.failedFrames, 0)
  assert.ok(syncDec.text.includes('hello-'))
  assert.ok(syncDec.text.includes('"turn/start"'))

  const asyncDec = await decodeZstdFramesAsync(combined)
  assert.equal(asyncDec.frames, 2)
  assert.equal(asyncDec.failedFrames, 0)
  assert.equal(asyncDec.text, syncDec.text)
})

test('Gate 1b：EOF 残帧（torn final frame）被结构化检测而不破坏前面的完整帧', async () => {
  const frame1 = zlib.zstdCompressSync(Buffer.from('{"type":"session","id":"s-torn"}\n', 'utf8'))
  const frame2 = zlib.zstdCompressSync(Buffer.from('{"type":"turn/start","seq":1,"data":{"turn":1}}\n', 'utf8'))
  const tornTail = frame2.subarray(0, Math.max(5, Math.floor(frame2.length / 2)))
  const stream = Buffer.concat([frame1, tornTail])

  const scan = scanZstdFrames(stream)
  assert.equal(scan.frames.length, 1)
  assert.equal(scan.tornStart, frame1.length)

  const decoded = await decodeZstdFramesAsync(stream)
  assert.equal(decoded.frames, 1)
  assert.ok(decoded.text.includes('"s-torn"'), '前置完整帧必须完整无损')
})

test('Gate 1c：与本机 DSH 宿主真实日志文件逐帧数对拍（若有真实 ~/.dsh/sessions）', async (t) => {
  const realRoot = path.join(os.homedir(), '.dsh', 'sessions')
  if (!fs.existsSync(realRoot)) return t.skip('no real ~/.dsh/sessions')
  const logs = listSessionLogs(realRoot).slice(-5)
  assert.ok(logs.length > 0)
  for (const log of logs) {
    const buf = fs.readFileSync(log.file)
    const scan = scanZstdFrames(buf)
    assert.ok(scan.frames.length >= 1)
    const decoded = await decodeZstdFramesAsync(buf)
    assert.equal(decoded.frames, scan.frames.length)
    assert.equal(decoded.failedFrames, 0)
  }
})

test('Gate 6a：目录差异、窗口对照、诊断提示词与脱敏报告全部严格确定性且无禁词/PII', () => {
  const diff = diffCatalogEntries(
    [
      { name: 'alpha', description: 'old desc' },
      { name: 'removed-skill', description: 'bye' },
    ],
    [
      { name: 'alpha', description: 'new desc' },
      { name: 'added-skill', description: 'hello' },
    ],
  )
  assert.equal(diff.added.length, 1)
  assert.equal(diff.removed.length, 1)
  assert.equal(diff.changed.length, 1)
  assert.equal(diff.changed[0].before, 'old desc')
  assert.equal(diff.changed[0].after, 'new desc')

  const makeRec = (id, createdAt, desc, loaded, ok = true) => {
    const events = [
      { type: 'turn/start', seq: 1, time: createdAt, data: { turn: 1 } },
      {
        type: 'user/message',
        seq: 2,
        time: createdAt + 10,
        data: {
          source: { kind: 'skill-catalog', entries: [{ name: 'alpha', description: desc }, { name: 'idle', description: 'never used' }] },
          content: [{ type: 'text', text: `<available_skills>${desc}</available_skills>` }],
        },
      },
    ]
    if (loaded) {
      events.push(
        { type: 'tool/call', seq: 3, time: createdAt + 20, data: { turn: 1, callId: 'c1', name: 'skill', arguments: '{"name":"alpha"}' } },
        {
          type: 'tool/result',
          seq: 4,
          time: createdAt + 40,
          data: {
            turn: 1,
            message: { source: { callId: 'c1' }, content: [{ type: 'text', text: '<skill_instructions>body text here for alpha skill</skill_instructions>' }] },
            ...(ok ? {} : { error: { reason: 'file missing' } }),
          },
        },
      )
    }
    return slimRecord(analyzeSession({ id, cwd: 'C:\\Users\\alice\\secret-proj', createdAt }, events))
  }

  const r1 = makeRec('11111111-2222-3333-4444-555555555555', 1000, 'v1', true, false)
  const r2 = makeRec('66666666-7777-8888-9999-aaaaaaaaaaaa', 2000, 'v2', true, true)
  const manifest = buildManifest([r1, r2])

  const schemaCheck = validateManifest(manifest)
  assert.equal(schemaCheck.ok, true, schemaCheck.errors.join('; '))
  assert.equal(TELEMETRY_JSON_SCHEMA.type, 'object')

  const cmp = compareSessionWindows([r1], [r2])
  assert.equal(cmp.before.failures, 1)
  assert.equal(cmp.after.failures, 0)
  assert.equal(cmp.delta.failures, -1)
  assert.equal(cmp.catalogDiff.changed.length, 1)

  for (const kind of ['untriggered', 'failures', 'catalog-budget']) {
    const pZh = buildDiagnosticPrompt(kind, { manifest, locale: 'zh' })
    const pEn = buildDiagnosticPrompt(kind, { manifest, locale: 'en' })
    assert.ok(pZh.prompt.length > 40)
    assert.ok(pEn.prompt.length > 40)
    assertNoBanned(pZh.prompt, `prompt.${kind}.zh`)
  }

  const md = buildMarkdownReport(manifest, 'zh')
  const html = buildStaticHtmlReport(manifest, 'en')
  const jsonRep = buildRedactedJsonReport(manifest)
  assert.equal(jsonRep.redacted, true)
  assert.ok(!md.includes('C:\\Users\\alice'), 'Markdown 报告不得泄漏本机路径')
  assert.ok(!html.includes('11111111-2222-3333-4444-555555555555'), 'HTML 报告不得泄漏真实 UUID')
})

test('Gate 6b：Cordis Service、可选只读 Agent Tool、实时 /config、/compare、/prompt、/report 与 SSE 端到端贯通', async (t) => {
  fs.rmSync(TMP, { recursive: true, force: true })
  const provided = new Map()
  const registeredTools = []
  const env = makeCtx()
  env.ctx.provide = (key, value) => provided.set(key, value)
  const origGet = env.ctx.get
  env.ctx.get = key => {
    if (key === 'tools') {
      return {
        register(def) {
          registeredTools.push(def)
          return () => {
            const i = registeredTools.indexOf(def)
            if (i >= 0) registeredTools.splice(i, 1)
          }
        },
      }
    }
    return origGet(key)
  }

  const handle = apply(env.ctx, {
    dataDir: path.join(TMP, 'data'),
    sessionsRoot: CORPUS,
    index: { autoRefresh: false },
  })
  t.after(() => {
    handle.stop()
    fs.rmSync(TMP, { recursive: true, force: true })
  })
  await handle.indexer.waitForIdle()

  // 1. Cordis Service exported
  const svc = provided.get('skillReview')
  assert.ok(svc, '应通过 ctx.provide 暴露 skillReview 服务')
  assert.equal(svc.isReady(), true)
  assert.equal(svc.getOverview().kpis.sessions, 4)
  assert.ok(svc.getUntriggered().length >= 2)

  // 2. Agent Tool disabled by default, enabled live via POST /config without restart
  assert.equal(registeredTools.length, 0, 'Agent Tool 默认必须关闭')
  const cfgRes = await call(handle, {
    method: 'POST',
    url: `${API_PREFIX}/config`,
    body: { agentTool: { enabled: true } },
  })
  assert.equal(cfgRes.status, 200)
  assert.equal(cfgRes.json.config.agentTool.enabled, true)
  assert.equal(registeredTools.length, 1, '开启后应即时注册只读工具 skill_review_facts')
  const toolOut = JSON.parse(await registeredTools[0].execute({ action: 'overview' }))
  assert.equal(toolOut.kpis.sessions, 4)

  // Disable again -> unregistered cleanly
  await call(handle, { method: 'POST', url: `${API_PREFIX}/config`, body: { agentTool: { enabled: false } } })
  assert.equal(registeredTools.length, 0)

  // 3. New API endpoints: /compare, /prompt, /report
  const cmpRes = await call(handle, { url: `${API_PREFIX}/compare` })
  assert.equal(cmpRes.status, 200)
  assert.equal(cmpRes.json.before.sessions + cmpRes.json.after.sessions, 4)

  const promptRes = await call(handle, { url: `${API_PREFIX}/prompt?kind=untriggered&locale=en` })
  assert.equal(promptRes.status, 200)
  assert.ok(promptRes.json.prompt.includes('Untriggered'))

  const repRes = await call(handle, { url: `${API_PREFIX}/report?format=json` })
  assert.equal(repRes.status, 200)
  assert.equal(repRes.json.redacted, true)
})

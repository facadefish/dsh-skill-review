/**
 * 会话日志读取（只读）。
 *
 * 两份宿主日志的物理形态：
 * - `$DSH_HOME/sessions/<mangled-cwd>/<sessionId>/session.v4.jsonl.zstd`
 * - 内容是「多帧 zstd 拼接」：每次追加产生一帧，`zlib.zstdDecompressSync(buf)`
 *   只解第一帧（本机实测：334KB 的文件只返回 271 字节），必须找到每帧的
 *   魔数 `28 b5 2f fd` 逐帧解压。
 *
 * 本模块只做「字节 → 行 → JSON」三件事，不判断任何业务含义；
 * 业务抽在 `parse.js`，这样解析器可以脱离插件、脱离宿主单独跑。
 *
 * @module lib/logfile
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

/** zstd 帧魔数（小端读作 0xFD2FB528）。 */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

/** 日志文件名；宿主升级格式时会变成 session.v5…，这里按名字探测。 */
export const LOG_BASENAME = 'session.v4.jsonl.zstd'

/**
 * 逐帧解压。
 *
 * 做法是「按魔数切段」：把相邻两个魔数之间（最后一个到文件末尾）的字节
 * 单独交给 zstd。不能像最初那样「从每个魔数一直解到文件末尾」——那样
 * 每个偏移都会解出一整帧，只要魔数字节恰好出现在某帧的压缩载荷里
 * （实测 5.4MB 的会话日志里出现过 2 次），就会多出一段重复内容，
 * 事件数被凭空加 2，`counts.events` 与真值对不上。
 *
 * 切段之后，落进载荷里的假魔数切出来的是残片，解压失败计入
 * `failedFrames` 并被丢掉，不会污染结果。
 *
 * @param {Buffer} buf 整个日志文件
 * @returns {{text: string, frames: number, failedFrames: number}}
 */
export function decodeZstdFrames(buf) {
  const offsets = []
  let at = 0
  for (;;) {
    at = buf.indexOf(ZSTD_MAGIC, at)
    if (at === -1) break
    offsets.push(at)
    at += 4
  }
  if (offsets.length === 0) {
    // 单帧（无魔数）是异常情况：交给 zstd 自己报错，由调用方计入损坏会话。
    return { text: zlib.zstdDecompressSync(buf).toString('utf8'), frames: 1, failedFrames: 0 }
  }
  const parts = []
  let failedFrames = 0
  for (let i = 0; i < offsets.length; i += 1) {
    const start = offsets[i]
    const end = i + 1 < offsets.length ? offsets[i + 1] : buf.length
    try {
      parts.push(zlib.zstdDecompressSync(buf.subarray(start, end)))
    } catch {
      failedFrames += 1
    }
  }
  return { text: Buffer.concat(parts).toString('utf8'), frames: offsets.length, failedFrames }
}

/**
 * 文本 → JSON 行。坏行保留计数，不当成致命错误：日志在会话进行中被读到
 * 时，最后一行常常只写了一半。
 *
 * @param {string} text
 * @returns {{lines: object[], badLines: number}}
 */
export function parseJsonLines(text) {
  const lines = []
  let badLines = 0
  for (const line of text.split('\n')) {
    if (!line) continue
    try {
      lines.push(JSON.parse(line))
    } catch {
      badLines += 1
    }
  }
  return { lines, badLines }
}

/**
 * 读一个日志文件，拆出 header 与事件。
 *
 * 首行约定是 `{"type":"session",version:4,…}`；缺失时用目录名兜底，仍然
 * 返回事件（比整份丢掉更有用）。
 *
 * @param {string} file
 * @returns {{header: object, events: object[], badLines: number, frames: number, failedFrames: number, error: string|null}}
 */
export function readSessionLog(file) {
  const blank = { header: {}, events: [], badLines: 0, frames: 0, failedFrames: 0, error: null }
  let buf
  try {
    buf = fs.readFileSync(file)
  } catch (err) {
    return { ...blank, error: `read: ${err?.message ?? err}` }
  }
  let decoded
  try {
    decoded = decodeZstdFrames(buf)
  } catch (err) {
    return { ...blank, error: `zstd: ${err?.message ?? err}` }
  }
  const { lines, badLines } = parseJsonLines(decoded.text)
  let header = null
  const events = []
  for (const line of lines) {
    if (line && line.type === 'session' && header === null) {
      header = line
      continue
    }
    events.push(line)
  }
  if (!header) {
    header = { id: path.basename(path.dirname(file)), version: null }
  }
  return {
    header,
    events,
    badLines,
    frames: decoded.frames,
    failedFrames: decoded.failedFrames,
    error: null,
  }
}

/**
 * 列出会话日志（与扫描器同一口径：文件名精确匹配）。
 *
 * 按 mtime 升序返回是有意的：索引器只处理「最近 N 份」（slice(-N)），
 * 排序决定哪些老会话不进清单——旧的不是删掉，只是不在本次索引里。
 *
 * @param {string} root `$DSH_HOME/sessions`
 * @returns {Array<{file: string, dir: string, sizeBytes: number, mtimeMs: number}>}
 */
export function listSessionLogs(root) {
  const out = []
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        stack.push(full)
        continue
      }
      if (ent.name !== LOG_BASENAME) continue
      try {
        const st = fs.statSync(full)
        out.push({ file: full, dir: path.dirname(full), sizeBytes: st.size, mtimeMs: st.mtimeMs })
      } catch {
        // 正在被宿主改写的文件读不到尺寸：跳过，下一轮刷新再来。
      }
    }
  }
  out.sort((a, b) => a.mtimeMs - b.mtimeMs)
  return out
}
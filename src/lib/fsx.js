/**
 * 落盘小工具：原子写、按行追加、宽容读取。
 *
 * 数据目录里的每个文件都可能被「上一次崩溃」留下半截内容，所以读取一律
 * 返回 `{ok,value,error}` 而不是抛；写入先写临时文件再 rename，读者永远
 * 看不到半个 JSON。
 *
 * @module lib/fsx
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

export function ensureDirSync(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

export async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true })
}

export function exists(file) {
  try {
    fs.accessSync(file, fs.constants.F_OK)
    return true
  } catch {
    return false
  }
}

/** 读 JSON；坏文件不抛。 */
export function readJson(file, fallback = null) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    if (err?.code === 'ENOENT') return { ok: false, missing: true, value: fallback, error: null }
    return { ok: false, missing: false, value: fallback, error: String(err?.message ?? err) }
  }
  try {
    return { ok: true, missing: false, value: JSON.parse(text), error: null }
  } catch (err) {
    return { ok: false, missing: false, value: fallback, error: `JSON: ${String(err?.message ?? err)}` }
  }
}

/** 原子写 JSON（同目录 tmp + rename）。 */
export async function writeJsonAtomic(file, value, pretty = false) {
  await ensureDir(path.dirname(file))
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`
  const text = JSON.stringify(value, null, pretty ? 2 : 0)
  await fsp.writeFile(tmp, text, 'utf8')
  try {
    await fsp.rename(tmp, file)
  } catch (err) {
    await fsp.rm(tmp, { force: true })
    throw err
  }
}

/** 逐行追加；调用方负责串行化（capture 自己排队）。 */
export async function appendLine(file, line) {
  await ensureDir(path.dirname(file))
  await fsp.appendFile(file, `${line}\n`, 'utf8')
}

/** 按行读文本；末行没有换行也算一行。 */
export async function readLines(file, limit = 0) {
  let text
  try {
    text = await fsp.readFile(file, 'utf8')
  } catch (err) {
    return { ok: false, lines: [], error: String(err?.message ?? err) }
  }
  const lines = text.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return { ok: true, lines: limit > 0 ? lines.slice(-limit) : lines, error: null }
}

export async function readdirSafe(dir) {
  try {
    return await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

export function rmForce(file) {
  try {
    fs.rmSync(file, { force: true })
  } catch {
    // 尽力而为。
  }
}
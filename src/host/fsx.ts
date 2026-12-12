import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

export function ensureDirSync(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
}

export function exists(target: string): boolean {
  try {
    fs.accessSync(target)
    return true
  } catch {
    return false
  }
}

export function readJson<T = unknown>(
  file: string,
  fallback: T,
): { ok: boolean; value: T; error: string | null } {
  try {
    const text = fs.readFileSync(file, 'utf8')
    return { ok: true, value: JSON.parse(text) as T, error: null }
  } catch (err: any) {
    return { ok: false, value: fallback, error: err?.code ?? String(err?.message ?? err) }
  }
}

export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const dir = path.dirname(file)
  await fsp.mkdir(dir, { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`
  const data = JSON.stringify(value)
  await fsp.writeFile(tmp, data, 'utf8')
  await fsp.rename(tmp, file)
}

export async function appendLine(file: string, line: string): Promise<void> {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  await fsp.appendFile(file, `${line}\n`, 'utf8')
}

export async function readLines(file: string): Promise<{ ok: boolean; lines: string[]; error: string | null }> {
  try {
    const text = await fsp.readFile(file, 'utf8')
    return { ok: true, lines: text.split('\n'), error: null }
  } catch (err: any) {
    return { ok: false, lines: [], error: err?.code ?? String(err?.message ?? err) }
  }
}

export async function readdirSafe(dir: string): Promise<fs.Dirent[]> {
  try {
    return await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

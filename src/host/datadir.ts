import fs from 'node:fs'
import path from 'node:path'
import { LEGACY_DATA_DIR_NAME, defaultDataDir } from './config.ts'

export interface AdoptDataDirResult {
  readonly dataDir: string
  readonly migrated: boolean
  readonly legacyDir: string | null
  readonly warning: string | null
}

/**
 * One-time safe adoption of legacy `<dshHome>/skill-insight` into `<dshHome>/skill-review`.
 * Never deletes the legacy directory; falls back to legacy on copy error.
 */
export function adoptLegacyDataDir(
  options: { dataDir?: string; dshHome?: string; fsImpl?: typeof fs } = {},
): AdoptDataDirResult {
  const { dataDir = '', dshHome = '' } = options
  const io = options.fsImpl ?? fs
  const unchanged = (warning: string | null): AdoptDataDirResult => ({
    dataDir,
    legacyDir: null,
    migrated: false,
    warning,
  })

  if (typeof dataDir !== 'string' || dataDir === '') return unchanged(null)
  if (typeof dshHome !== 'string' || dshHome === '') return unchanged(null)
  if (path.resolve(dataDir) !== path.resolve(defaultDataDir(dshHome))) return unchanged(null)

  const legacyDir = path.join(dshHome, LEGACY_DATA_DIR_NAME)
  if (io.existsSync(dataDir)) return { dataDir, legacyDir, migrated: false, warning: null }
  if (!io.existsSync(legacyDir)) return { dataDir, legacyDir, migrated: false, warning: null }

  const staging = `${dataDir}.migrating`
  // Only copy active v1.0 artifacts (capture sidecar logs, token, runtime overrides, metadata).
  // Skip obsolete v0.3 JSON caches (`sessions/`, `manifest.json`) because v1.0 rebuilds them into
  // `index.sqlite` directly from `~/.dsh/sessions` + `capture/`, avoiding blocking startup copies.
  const MIGRATABLE_ENTRIES = ['capture', 'token', 'runtime-overrides.json', '_meta.json', 'meta.json']
  try {
    io.rmSync(staging, { recursive: true, force: true })
    io.mkdirSync(staging, { recursive: true })
    for (const entry of MIGRATABLE_ENTRIES) {
      const src = path.join(legacyDir, entry)
      if (!io.existsSync(src)) continue
      io.cpSync(src, path.join(staging, entry), { recursive: true, force: true })
    }
    io.renameSync(staging, dataDir)
    return { dataDir, legacyDir, migrated: true, warning: null }
  } catch (err: any) {
    try {
      io.rmSync(staging, { recursive: true, force: true })
    } catch {
      // ignore cleanup error
    }
    const reason = err?.code ?? err?.message ?? String(err)
    return {
      dataDir: legacyDir,
      legacyDir,
      migrated: false,
      warning: `legacy data dir migration failed (${reason}); falling back to the legacy directory`,
    }
  }
}

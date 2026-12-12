/**
 * Node 24 native `node:sqlite` disposable derived index store.
 *
 * Follows DSH host's own `dsh-session-query-sqlite` discipline:
 * - `PRAGMA application_id` guards against touching foreign databases.
 * - `PRAGMA user_version` matches `INDEX_SCHEMA_VERSION`; mismatch cleanly
 *   drops and recreates our derived tables (D11: rebuild instead of dual-read).
 * - WAL journal mode + FTS5 full-text search across session titles, projects,
 *   cwds and skill names.
 * - Bounded in-memory LRU cache (256 records) keeps RSS flat even with 5,000+
 *   indexed sessions while serving single-session lookups in <1ms.
 *
 * @module storage/sqlite-store
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  INDEX_SCHEMA_VERSION,
  type SessionFactRecord,
  type TelemetryManifest,
} from '../schema/telemetry.ts'

export const SQLITE_APPLICATION_ID = 0x44535231 // "DSR1"
const LRU_CAPACITY = 256

const DERIVED_TABLES = new Set([
  'meta',
  'sessions',
  'sessions_fts',
  'sessions_fts_data',
  'sessions_fts_idx',
  'sessions_fts_content',
  'sessions_fts_docsize',
  'sessions_fts_config',
])

export interface SessionSignatureRow {
  readonly id: string
  readonly signature: string
  readonly mtimeMs: number | null
  readonly sizeBytes: number | null
}

export class SkillReviewStore {
  readonly dbPath: string
  private db: DatabaseSync
  private closed = false
  private lru = new Map<string, SessionFactRecord>()

  constructor(dbPath: string) {
    this.dbPath = dbPath
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true })
    }
    this.db = new DatabaseSync(dbPath)
    this.initSchema()
  }

  private initSchema(): void {
    const appRow = this.db.prepare('PRAGMA application_id').get() as { application_id: number }
    const verRow = this.db.prepare('PRAGMA user_version').get() as { user_version: number }
    const existingTables = (
      this.db
        .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'virtual table') AND name NOT GLOB 'sqlite_*'")
        .all() as Array<{ name: string }>
    ).map(row => row.name)

    if (appRow.application_id !== 0 && appRow.application_id !== SQLITE_APPLICATION_ID) {
      this.db.close()
      throw new Error(`sqlite database at "${this.dbPath}" belongs to another application`)
    }
    if (appRow.application_id === 0 && existingTables.length > 0) {
      this.db.close()
      throw new Error(`sqlite database at "${this.dbPath}" is not an empty or recognized dsh-skill-review index`)
    }

    if (appRow.application_id === SQLITE_APPLICATION_ID && verRow.user_version !== INDEX_SCHEMA_VERSION) {
      this.resetDerivedTables(existingTables)
    }

    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA temp_store = MEMORY;
      PRAGMA busy_timeout = 5000;
      PRAGMA application_id = ${SQLITE_APPLICATION_ID};
      PRAGMA user_version = ${INDEX_SCHEMA_VERSION};

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        signature TEXT NOT NULL,
        mtime_ms REAL,
        size_bytes INTEGER,
        project TEXT,
        title TEXT,
        created_at REAL,
        updated_at REAL,
        loads INTEGER NOT NULL DEFAULT 0,
        failures INTEGER NOT NULL DEFAULT 0,
        record_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project);

      CREATE VIRTUAL TABLE IF NOT EXISTS sessions_fts USING fts5(
        id UNINDEXED,
        title,
        project,
        cwd,
        skills
      );
    `)
  }

  private resetDerivedTables(existingTables: readonly string[]): void {
    const foreign = existingTables.filter(name => !DERIVED_TABLES.has(name))
    if (foreign.length > 0) {
      throw new Error(`refusing to reset database with unknown tables: ${foreign.join(', ')}`)
    }
    this.db.exec('DROP TABLE IF EXISTS sessions_fts; DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS meta;')
    this.lru.clear()
  }

  private touchLru(id: string, record: SessionFactRecord): void {
    if (this.lru.has(id)) this.lru.delete(id)
    this.lru.set(id, record)
    if (this.lru.size > LRU_CAPACITY) {
      const oldest = this.lru.keys().next().value
      if (oldest !== undefined) this.lru.delete(oldest)
    }
  }

  readMeta<T>(key: string): T | null {
    if (this.closed) return null
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
    if (!row) return null
    try {
      return JSON.parse(row.value) as T
    } catch {
      return null
    }
  }

  readManifest(): TelemetryManifest | null {
    const manifest = this.readMeta<TelemetryManifest>('manifest')
    if (!manifest || manifest.schemaVersion !== INDEX_SCHEMA_VERSION) return null
    return manifest
  }

  readAllSignatures(): Map<string, SessionSignatureRow> {
    if (this.closed) return new Map()
    const rows = this.db
      .prepare('SELECT id, signature, mtime_ms, size_bytes FROM sessions')
      .all() as Array<{ id: string; signature: string; mtime_ms: number | null; size_bytes: number | null }>
    const map = new Map<string, SessionSignatureRow>()
    for (const row of rows) {
      map.set(row.id, {
        id: row.id,
        signature: row.signature,
        mtimeMs: row.mtime_ms,
        sizeBytes: row.size_bytes,
      })
    }
    return map
  }

  getSession(id: string): SessionFactRecord | null {
    if (this.closed) return null
    const cached = this.lru.get(id)
    if (cached) {
      this.touchLru(id, cached)
      return cached
    }
    const row = this.db.prepare('SELECT record_json FROM sessions WHERE id = ?').get(id) as
      | { record_json: string }
      | undefined
    if (!row) return null
    try {
      const parsed = JSON.parse(row.record_json) as SessionFactRecord
      this.touchLru(id, parsed)
      return parsed
    } catch {
      return null
    }
  }

  getManyDetailed(ids: readonly string[]): { records: SessionFactRecord[]; corruptedIds: string[] } {
    if (this.closed || ids.length === 0) return { records: [], corruptedIds: [] }
    const result = new Map<string, SessionFactRecord>()
    const corruptedIds: string[] = []
    const missingIds: string[] = []

    for (const id of ids) {
      const cached = this.lru.get(id)
      if (cached) result.set(id, cached)
      else missingIds.push(id)
    }

    const CHUNK = 400
    for (let i = 0; i < missingIds.length; i += CHUNK) {
      const slice = missingIds.slice(i, i + CHUNK)
      const placeholders = slice.map(() => '?').join(',')
      const rows = this.db
        .prepare(`SELECT id, record_json FROM sessions WHERE id IN (${placeholders})`)
        .all(...slice) as Array<{ id: string; record_json: string }>
      for (const row of rows) {
        try {
          const parsed = JSON.parse(row.record_json) as SessionFactRecord
          this.touchLru(row.id, parsed)
          result.set(row.id, parsed)
        } catch {
          corruptedIds.push(row.id)
        }
      }
    }

    const ordered: SessionFactRecord[] = []
    for (const id of ids) {
      const rec = result.get(id)
      if (rec) ordered.push(rec)
    }
    return { records: ordered, corruptedIds }
  }

  getMany(ids: readonly string[]): SessionFactRecord[] {
    return this.getManyDetailed(ids).records
  }

  getAllRecords(): SessionFactRecord[] {
    if (this.closed) return []
    const rows = this.db.prepare('SELECT id, record_json FROM sessions ORDER BY updated_at DESC').all() as Array<{
      id: string
      record_json: string
    }>
    const out: SessionFactRecord[] = []
    for (const row of rows) {
      try {
        out.push(JSON.parse(row.record_json) as SessionFactRecord)
      } catch {
        // skip
      }
    }
    return out
  }

  /** Full-text search via SQLite FTS5 across session titles, projects, cwds, and skill names. */
  searchSessionIds(queryText: string, limit = 500): string[] {
    if (this.closed) return []
    const cleaned = queryText
      .replace(/["'*():^]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(term => `"${term}"*`)
      .join(' ')
    if (!cleaned) return []
    try {
      const rows = this.db
        .prepare('SELECT id FROM sessions_fts WHERE sessions_fts MATCH ? LIMIT ?')
        .all(cleaned, limit) as Array<{ id: string }>
      return rows.map(r => r.id)
    } catch {
      return []
    }
  }

  /**
   * Single atomic commit: upserts changed sessions, prunes removed sessions,
   * updates FTS5 index, and commits the new manifest together.
   */
  commitGeneration(input: {
    upserts: ReadonlyArray<{ id: string; signature: string; record: SessionFactRecord }>
    keepIds: ReadonlySet<string>
    manifest: TelemetryManifest
    captureSince: number | null
  }): void {
    if (this.closed) return
    const { upserts, keepIds, manifest, captureSince } = input

    const upsertSession = this.db.prepare(`
      INSERT INTO sessions (id, signature, mtime_ms, size_bytes, project, title, created_at, updated_at, loads, failures, record_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        signature = excluded.signature,
        mtime_ms = excluded.mtime_ms,
        size_bytes = excluded.size_bytes,
        project = excluded.project,
        title = excluded.title,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at,
        loads = excluded.loads,
        failures = excluded.failures,
        record_json = excluded.record_json
    `)
    const deleteFts = this.db.prepare('DELETE FROM sessions_fts WHERE id = ?')
    const insertFts = this.db.prepare(
      'INSERT INTO sessions_fts (id, title, project, cwd, skills) VALUES (?, ?, ?, ?, ?)',
    )
    const upsertMeta = this.db.prepare(`
      INSERT INTO meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `)

    const prunedIds: string[] = []
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const existingIds = (this.db.prepare('SELECT id FROM sessions').all() as Array<{ id: string }>).map(r => r.id)
      const deleteSession = this.db.prepare('DELETE FROM sessions WHERE id = ?')
      for (const oldId of existingIds) {
        if (!keepIds.has(oldId)) {
          deleteSession.run(oldId)
          deleteFts.run(oldId)
          prunedIds.push(oldId)
        }
      }

      for (const item of upserts) {
        const rec = item.record
        const skillsText = [...new Set((rec.instances ?? []).map(i => i.skill))].join(' ')
        upsertSession.run(
          item.id,
          item.signature,
          rec.revision?.mtimeMs ?? null,
          rec.revision?.sizeBytes ?? null,
          rec.session?.project ?? '未命名项目',
          rec.session?.title ?? '',
          rec.session?.createdAt ?? null,
          rec.revision?.mtimeMs ?? rec.session?.updatedAt ?? null,
          rec.counts?.loads ?? 0,
          rec.counts?.failures ?? 0,
          JSON.stringify(rec),
        )
        deleteFts.run(item.id)
        insertFts.run(
          item.id,
          rec.session?.title ?? '',
          rec.session?.project ?? '',
          rec.session?.cwd ?? '',
          skillsText,
        )
      }

      upsertMeta.run('manifest', JSON.stringify(manifest))
      upsertMeta.run('captureSince', JSON.stringify(captureSince))
      upsertMeta.run('schemaVersion', JSON.stringify(INDEX_SCHEMA_VERSION))
      upsertMeta.run('builtAt', JSON.stringify(manifest.builtAt))
      this.db.exec('COMMIT')
    } catch (err) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // ignore rollback failure
      }
      throw err
    }

    // Mutate in-memory LRU only after SQLite COMMIT succeeds so rollbacks never leave ghost entries.
    for (const oldId of prunedIds) this.lru.delete(oldId)
    for (const item of upserts) this.touchLru(item.id, item.record)
  }

  stats(): { sessionRows: number; lruSize: number; dbBytes: number } {
    if (this.closed) return { sessionRows: 0, lruSize: 0, dbBytes: 0 }
    const row = this.db.prepare('SELECT COUNT(*) as c FROM sessions').get() as { c: number }
    let dbBytes = 0
    if (this.dbPath !== ':memory:') {
      try {
        dbBytes = fs.statSync(this.dbPath).size
      } catch {
        dbBytes = 0
      }
    }
    return { sessionRows: row.c, lruSize: this.lru.size, dbBytes }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.lru.clear()
    try {
      this.db.close()
    } catch {
      // ignore close error
    }
  }
}

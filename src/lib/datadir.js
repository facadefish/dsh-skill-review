/**
 * 旧数据目录接管：v0.2.0 把默认数据目录从 insight 后缀搬到 review 后缀。
 *
 * 配置归一化（`lib/config.js`）承诺零 I/O，所以「旧目录还在不在」只能在这里判断。
 * 规则按保守到激进排列：
 *
 * 1. 用的不是默认目录（用户显式配置了 `dataDir`）→ 完全不动。
 * 2. 新目录已存在 → 以新目录为准，**不合并**旧内容，旧目录原样留着当备份。
 * 3. 新目录不存在、旧目录存在 → 复制旧目录到 `<dataDir>.migrating`，成功后
 *    整目录 rename 成 `<dataDir>`：rename 是原子的，宿主中途被杀也不会留下半个
 *    新目录。旧目录不删，用户自己决定何时清理。
 * 4. 复制失败 → 删暂存，回退到旧目录继续读写并返回 warning：宁可继续用老地方，
 *    也不让历史索引在界面上凭空消失。
 * 5. 两边都不存在 → 原样返回，由调用方建空目录。
 *
 * 只做「一次性复制」，不做移动，也不删任何用户数据。
 *
 * @module lib/datadir
 */
import fs from 'node:fs'
import path from 'node:path'
import { defaultDataDir } from './config.js'

/** 旧默认目录名（v0.1.x）。迁移代码必须保留这个字面量，否则老用户历史无法接管。 */
export const LEGACY_DATA_DIR_NAME = 'skill-insight'

/**
 * 接管旧默认数据目录。
 *
 * @param {{
 *   dataDir: string,
 *   dshHome: string,
 *   fsImpl?: typeof fs,
 * }} options `fsImpl` 只给测试注入失败场景用。
 * @returns {{dataDir: string, legacyDir: string|null, migrated: boolean, warning: string|null}}
 *   `dataDir` 是调用方接下来该用的目录；`migrated` 表示这次真的复制成功；
 *   `warning` 非空时调用方应写进宿主日志。
 */
export function adoptLegacyDataDir(options = {}) {
  const { dataDir, dshHome } = options
  const io = options.fsImpl ?? fs
  const unchanged = warning => ({ dataDir, legacyDir: null, migrated: false, warning })

  if (typeof dataDir !== 'string' || dataDir === '') return unchanged(null)
  if (typeof dshHome !== 'string' || dshHome === '') return unchanged(null)
  // 用户自己挑了目录就尊重用户：旧默认目录的去留不该影响自定义路径。
  if (path.resolve(dataDir) !== path.resolve(defaultDataDir(dshHome))) return unchanged(null)

  const legacyDir = path.join(dshHome, LEGACY_DATA_DIR_NAME)
  if (io.existsSync(dataDir)) return { dataDir, legacyDir, migrated: false, warning: null }
  if (!io.existsSync(legacyDir)) return { dataDir, legacyDir, migrated: false, warning: null }

  const staging = `${dataDir}.migrating`
  try {
    io.rmSync(staging, { recursive: true, force: true })
    io.cpSync(legacyDir, staging, { recursive: true, force: true })
    io.renameSync(staging, dataDir)
    return { dataDir, legacyDir, migrated: true, warning: null }
  } catch (error) {
    try {
      io.rmSync(staging, { recursive: true, force: true })
    } catch {
      // 暂存目录清不掉也不该盖住真正的复制错误。
    }
    const reason = error?.code ?? error?.message ?? String(error)
    return {
      dataDir: legacyDir,
      legacyDir,
      migrated: false,
      warning: `legacy data dir migration failed (${reason}); falling back to the legacy directory`,
    }
  }
}

#!/usr/bin/env node
/**
 * 一条命令安装：自动探测 dsh 版本 → 选插件版本 → 安装。
 *
 *   node install/run.mjs --profile web
 *   node install/run.mjs --dry-run
 *
 * 所有参数原样转给 `install/install.mjs`，这里只负责把「探测 + 选择 + 安装」
 * 串成默认行为，不重复实现任何判定。
 *
 * @module install/run.mjs
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const here = path.dirname(fileURLToPath(import.meta.url))
const result = spawnSync(process.execPath, [path.join(here, 'install.mjs'), ...process.argv.slice(2)], {
  stdio: 'inherit',
  windowsHide: true,
})
process.exitCode = result.status ?? 1

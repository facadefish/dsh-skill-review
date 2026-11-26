/**
 * 纯文本辅助：哈希、文本拼接、正文/资源头抽取、摘要。
 *
 * 单独成模块是为了断开 `parse.js` 与 `instances.js` 的循环依赖——两者都要
 * 抽技能正文和做摘要，但谁都不该 import 对方。这里只有纯函数，没有宿主
 * 依赖，也没有对会话结构的假设。
 *
 * @module lib/text
 */
import crypto from 'node:crypto'

export function sha256(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex')
}

/** `message.content[]` 里所有 `text` 块直接拼起来（渲染文本就是事实来源）。 */
export function textOf(message) {
  const parts = message?.content
  if (!Array.isArray(parts)) return ''
  let out = ''
  for (const part of parts) {
    if (part && typeof part.text === 'string') out += part.text
  }
  return out
}

/** 单行摘要：压掉换行与多余空白，超长截断。 */
export function excerpt(text, limit = 200) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  return clean.length > limit ? `${clean.slice(0, limit)}…` : clean
}

const INSTRUCTIONS_OPEN = '<skill_instructions>'
const INSTRUCTIONS_CLOSE = '</skill_instructions>'
const RESOURCES_OPEN = '<skill_resources>'
const RESOURCES_CLOSE = '</skill_resources>'

/**
 * 从 `tool/result` 的渲染文本里拆出正文、资源头、版本。
 *
 * 实测结构：`<skill_content name="x">` → 前言行 → `<skill_resources>`（含
 * `Base directory for this skill: <path>` 或 `managed by provider "<x>"`）→
 * `<skill_instructions>正文</skill_instructions>`。
 *
 * 关闭标签用 lastIndexOf 而不是 indexOf：正文里完全可能出现
 * `<skill_instructions>` 字样（比如讲解 skill 格式的文档），从后往前找
 * 才能把最后一个真正的闭合标签当边界。找不到标签时退化为整段文本，
 * 这样异常渲染也不会丢掉内容——大不了多算几个字符。
 *
 * @param {string} text
 * @returns {{body: string, chars: number, hash: string, resourceBase: object|null, version: string|null}}
 */
export function extractContent(text) {
  const source = String(text ?? '')
  const open = source.indexOf(INSTRUCTIONS_OPEN)
  const close = source.lastIndexOf(INSTRUCTIONS_CLOSE)
  const body = open >= 0 && close > open
    ? source.slice(open + INSTRUCTIONS_OPEN.length, close).trim()
    : source.trim()

  const resOpen = source.indexOf(RESOURCES_OPEN)
  const resClose = source.indexOf(RESOURCES_CLOSE)
  const resources = resOpen >= 0 && resClose > resOpen
    ? source.slice(resOpen + RESOURCES_OPEN.length, resClose)
    : ''

  return {
    body,
    chars: source.length,
    hash: sha256(body.length > 0 ? body : source),
    resourceBase: resourceBaseOf(resources, source),
    version: versionOf(body),
  }
}

/**
 * 资源头 → `SkillResourceBase`（§4 形态）。识别顺序就是确定性顺序：
 * 目录（最强，能直接定位文件）→ provider（不透明，只能说「由谁托管」）→
 * URL（网络资源）。都没有就是 null，界面显示「不可获得」，不猜。
 */
export function resourceBaseOf(resourcesText, fullText = '') {
  const dirMatch = /Base directory for this skill:\s*(.+)/.exec(resourcesText)
  if (dirMatch) return { kind: 'directory', path: dirMatch[1].trim() }
  const providerMatch = /managed by provider\s+"([^"]+)"/.exec(resourcesText)
  if (providerMatch) return { kind: 'opaque', description: providerMatch[1] }
  const urlMatch = /https?:\/\/[^\s)>\]`]+/.exec(resourcesText || fullText)
  if (urlMatch) return { kind: 'url', url: urlMatch[0] }
  return null
}

/** frontmatter 式 `version: x`（只在前 4KB 里找，避免正文误命中）。 */
export function versionOf(body) {
  const head = String(body ?? '').slice(0, 4096)
  const match = /^\s*version:\s*([^\s#]+)\s*$/m.exec(head)
  return match ? match[1] : null
}

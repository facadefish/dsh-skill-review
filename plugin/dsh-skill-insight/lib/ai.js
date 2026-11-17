/**
 * AI 归纳闸门（默认关）。
 *
 * 这一版**没有**接通模型调用：DSH 的 LLM 服务是 typert 远程流式适配器
 * （`packages/llm/llm/src/index.ts:354` 起），没有一个可以在这里安全调用的
 * `complete()`；猜一个远程调用形状，换来的是运行时必炸。所以本模块只做
 * 三件确定的事：
 *
 * 1. 默认关闭；开启后仍需 `config.ai.model` 指定模型。
 * 2. 关闭时返回模板句（`model:'template'`），并在响应里说清楚来源。
 * 3. 开启但未接线时返回 `model:'unavailable'` + `fallback:'template'`，
 *    不伪造「模型已归纳」。
 *
 * 缓存写在 `<dataDir>/cache/ai/<hash>.json`，key 含数据指纹，数据变了自动失效。
 *
 * @module lib/ai
 */
import crypto from 'node:crypto'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './fsx.js'

/**
 * 缓存键。把「范围 + 对象 + 数据指纹」一起哈希：同一段总结只要数据没变就
 * 复用，数据一变指纹就变、缓存自然失效——不需要手动清缓存。
 */
function cacheKey({ scope, id, fingerprint }) {
  return crypto.createHash('sha256')
    .update(`${scope}\u0000${id ?? ''}\u0000${fingerprint ?? ''}`)
    .digest('hex')
}

/**
 * @param {object} options
 * @param {string} options.dataDir
 * @param {{enabled: boolean, model: string}} options.config
 * @param {object} [options.logger]
 * @param {() => number} [options.now]
 */
export function createAi(options) {
  const { dataDir, config, logger = null, now = () => Date.now() } = options ?? {}
  const cacheDir = path.join(dataDir, 'cache', 'ai')
  const wired = false

  function cacheFile(key) {
    return path.join(cacheDir, `${key}.json`)
  }

  /**
   * @param {{scope: string, id?: string|null, template: string, fingerprint?: string|number|null, force?: boolean}} request
   */
  function summarize(request) {
    const scope = String(request?.scope ?? 'overview')
    const id = request?.id ?? null
    const template = String(request?.template ?? '')
    const fingerprint = request?.fingerprint ?? null
    const key = cacheKey({ scope, id, fingerprint })
    const file = cacheFile(key)

    if (request?.force !== true) {
      const cached = readJson(file, null)
      if (cached.ok && cached.value?.text) {
        return {
          text: cached.value.text,
          model: cached.value.model ?? 'template',
          cached: true,
          enabled: config.enabled,
          modelWired: wired,
          fallback: cached.value.model === 'template' ? 'template' : null,
        }
      }
    }

    if (!config.enabled) {
      return {
        text: template,
        model: 'template',
        cached: false,
        enabled: false,
        modelWired: false,
        fallback: 'template',
        note: 'AI 归纳默认关闭；这段文字由本地模板生成。',
      }
    }

    const result = {
      text: template,
      model: 'unavailable',
      cached: false,
      enabled: true,
      modelWired: false,
      fallback: 'template',
      note: `AI 归纳已开启（模型 ${config.model || '未指定'}），但本版本未接通模型调用；这段文字由本地模板生成。`,
    }
    try {
      void writeJsonAtomic(file, { text: result.text, model: result.model, at: now(), scope, id, fingerprint })
        .catch(err => logger?.warn?.(`dsh-skill-insight: ai cache write failed: ${err?.message ?? err}`))
    } catch (err) {
      logger?.warn?.(`dsh-skill-insight: ai cache write failed: ${err?.message ?? err}`)
    }
    return result
  }

  return { summarize, wired, cacheDir }
}
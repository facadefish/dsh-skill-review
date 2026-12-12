/**
 * Client mount & 4-surface verification against the REAL built `lib/client.js`.
 * Proves:
 *   1. Valid DSH `window.__ModuleLoader__.load({ id, factory })` wrapper.
 *   2. Registers all 4 DSH host surfaces (`main`, `sidebar.panellist`,
 *      `plugins.bundle.config`, `conversation.session.panel.section`,
 *      and `sidebarRightTabs` + `sidebar.right.pane.tab`) with clean disposal.
 *   3. Precision native CSS uses `--dsw-*` host tokens, zero `@keyframes`,
 *      and includes `prefers-reduced-motion: reduce`.
 *   4. Zero causal banned words across both zh & en dictionaries.
 *   5. All 7 hash routes parse & round-trip cleanly (including `#/compare`).
 *   6. Renders every surface without throwing using a lightweight React tree harness.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { assertNoBanned } from './helpers/copy-policy.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CLIENT_FILE = path.join(REPO, 'lib', 'client.js')

function makeFakeReact() {
  return {
    Fragment: Symbol.for('react.fragment'),
    createElement(type, props, ...children) {
      return { type, props: { ...(props ?? {}), children: children.length <= 1 ? children[0] : children } }
    },
    useState(init) {
      return [typeof init === 'function' ? init() : init, () => {}]
    },
    useEffect() {},
    useMemo(fn) {
      return fn()
    },
    useCallback(fn) {
      return fn
    },
  }
}

function loadClientModule(fakeReact = makeFakeReact()) {
  const code = fs.readFileSync(CLIENT_FILE, 'utf8')
  let loaded = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          loaded = entry
        },
      },
      location: { hash: '#/overview' },
      addEventListener() {},
      removeEventListener() {},
    },
    document: {
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '', parentNode: null }),
      head: { appendChild() {} },
    },
    navigator: { language: 'zh-CN' },
    console,
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(code, sandbox, { filename: CLIENT_FILE })
  assert.ok(loaded, 'lib/client.js must call window.__ModuleLoader__.load')
  const mod = loaded.factory(id => {
    if (id === 'react') return fakeReact
    throw new Error(`module not mounted: ${id}`)
  })
  return { id: loaded.id, mod }
}

test('模块格式：id 是包名，导出 apply / inject 与 __test__', () => {
  const { id, mod } = loadClientModule()
  assert.equal(id, 'dsh-skill-review')
  assert.equal(typeof mod.apply, 'function')
  assert.deepEqual([...mod.inject], ['slots', 'locale'])
  assert.ok(mod.__test__)
})

test('apply 注册全部 4 大宿主表面并在卸载时完整清理', () => {
  const { mod } = loadClientModule()
  const registeredSlots = []
  const rightTabs = []
  const registeredLocales = []
  const cleanups = []

  const ctx = {
    locale: {
      active: 'zh',
      register(ns, lang, dict) {
        registeredLocales.push({ ns, lang, keys: Object.keys(dict).length })
      },
    },
    slots: {
      register(meta, render) {
        registeredSlots.push({ meta, render })
        return () => {
          const idx = registeredSlots.findIndex(r => r.meta === meta)
          if (idx >= 0) registeredSlots.splice(idx, 1)
        }
      },
    },
    inject(deps, fn) {
      if (deps.includes('sidebarRightTabs')) {
        const subDispose = fn({
          slots: ctx.slots,
          sidebarRightTabs: {
            register(tab) {
              rightTabs.push(tab)
              return () => {
                const idx = rightTabs.indexOf(tab)
                if (idx >= 0) rightTabs.splice(idx, 1)
              }
            },
          },
        })
        return { dispose: subDispose }
      }
      return { dispose() {} }
    },
    get(key) {
      if (key === 'uiWorkspace') return { openSession() {} }
      return null
    },
    effect(fn) {
      const d = fn()
      if (typeof d === 'function') cleanups.push(d)
    },
  }

  const dispose = mod.apply(ctx)
  const slotNames = registeredSlots.map(s => s.meta.name)
  assert.ok(slotNames.includes('main'), '应注册 main 主工作台')
  assert.ok(slotNames.includes('sidebar.panellist'), '应注册左侧栏入口')
  assert.ok(slotNames.includes('plugins.bundle.config'), '应注册插件页配置卡')
  assert.ok(slotNames.includes('conversation.session.panel.section'), '应注册会话面板摘要条')
  assert.ok(slotNames.includes('sidebar.right.pane.tab'), '应注册右侧栏实时伴随面板')
  assert.ok(slotNames.includes('sidebar.right.pane.tab.title'), '应注册右侧栏标题槽')
  assert.equal(rightTabs.length, 1, '应注册 sidebarRightTabs 条目')
  assert.equal(registeredLocales.length, 2, '应注册 zh 和 en 两套客户端词典')

  const mainSlot = registeredSlots.find(s => s.meta.name === 'main')
  const sideSlot = registeredSlots.find(s => s.meta.name === 'sidebar.panellist')
  assert.equal(mainSlot.meta.key, sideSlot.meta.id)

  for (const s of registeredSlots) {
    assert.doesNotThrow(() => s.render({ sessionId: 'sess-1', size: 18 }))
  }
  assert.doesNotThrow(() => sideSlot.render({}))

  dispose()
  assert.equal(registeredSlots.length, 0)
  assert.equal(rightTabs.length, 0)
})

test('CSS 遵循宿主原生精密令牌规范：使用 --dsw-*、零 @keyframes、支持 prefers-reduced-motion', () => {
  const { mod } = loadClientModule()
  const css = mod.__test__.CSS
  assert.ok(css.includes('--dsw-alias-bg-base'), '应复用宿主背景令牌')
  assert.ok(css.includes('--dsw-alias-brand-primary'), '应复用宿主品牌令牌')
  assert.ok(css.includes('--dsw-alias-border-l2'), '应复用宿主边框令牌')
  assert.ok(!/@keyframes\b/i.test(css), '禁止 @keyframes 持续动画')
  assert.ok(css.includes('prefers-reduced-motion: reduce'), '必须提供 reduced-motion 降级')
  assert.ok(css.includes('container-type: inline-size'), '应使用容器查询适配窄栏与全屏')
})

test('中英双语词典键集合完整对齐、无因果禁词，且全部时间线事件码已翻译', () => {
  const { mod } = loadClientModule()
  const { zh, en } = mod.__test__.DICT
  const zhKeys = Object.keys(zh).sort()
  const enKeys = Object.keys(en).sort()
  assert.deepEqual(enKeys, zhKeys, 'zh 与 en 词典 key 必须一一对应')

  for (const [k, v] of Object.entries(zh)) assertNoBanned(v, `DICT.zh[${k}]`)
  for (const [k, v] of Object.entries(en)) assertNoBanned(v, `DICT.en[${k}]`)

  for (const code of ['catalog', 'load', 'invoke', 'result', 'compact', 'files']) {
    assert.ok(zh[`timeline.${code}`], `缺少中文时间线翻译: timeline.${code}`)
    assert.ok(en[`timeline.${code}`], `缺少英文时间线翻译: timeline.${code}`)
  }
})

test('parseHash 与 routeToHash 覆盖全部 7 条深链并安全回落总览', () => {
  const { mod } = loadClientModule()
  const { parseHash, routeToHash } = mod.__test__
  const plain = value => JSON.parse(JSON.stringify(value))

  assert.deepEqual(plain(parseHash('')), { view: 'overview' })
  assert.deepEqual(plain(parseHash('#/overview')), { view: 'overview' })
  assert.deepEqual(plain(parseHash('#/skills')), { view: 'skills' })
  assert.deepEqual(plain(parseHash('#/skill/my-skill')), { view: 'skill', name: 'my-skill' })
  assert.deepEqual(plain(parseHash('#/sessions')), { view: 'sessions' })
  assert.deepEqual(plain(parseHash('#/session/sess-1')), { view: 'session', id: 'sess-1' })
  assert.deepEqual(plain(parseHash('#/instance/sess-1/i-42')), { view: 'instance', sessionId: 'sess-1', instanceId: 'i-42' })
  assert.deepEqual(plain(parseHash('#/compare')), { view: 'compare' })
  assert.deepEqual(plain(parseHash('#/compare/alpha')), { view: 'compare', skill: 'alpha' })
  assert.deepEqual(plain(parseHash('#/unknown/path')), { view: 'overview' })

  assert.equal(routeToHash({ view: 'compare', skill: 'alpha' }), '#/compare/alpha')
  assert.equal(routeToHash({ view: 'instance', sessionId: 's1', instanceId: 'i-5' }), '#/instance/s1/i-5')
})

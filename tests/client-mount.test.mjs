/**
 * Client mount & 3-surface verification against the REAL built `lib/client.js`.
 * Proves:
 *   1. Valid DSH `window.__ModuleLoader__.load({ id, factory })` wrapper.
 *   2. Registers ONLY real, verified DSH 0.2.2/0.2.3 host surfaces (`main`, `sidebar.panellist`,
 *      `plugins.bundle.config`, `sidebar.right.pane.tab`, `sidebar.right.pane.tab.title`,
 *      plus `sidebarRightTabs`); fake `slots.register` THROWS on undeclared slot names.
 *   3. Precision native CSS uses ONLY real DSH `--dsw-*` tokens (no phantom `--dsw-alias-text-*`,
 *      `--dsw-alias-status-*`, or `--dsw-font-sans`), zero `@keyframes`, and supports
 *      `prefers-reduced-motion: reduce`.
 *   4. Locale follows real DSH `locale.getLocale()` API; zh & en dictionaries align 1:1 with zero banned words.
 *   5. Deep-link invokes real DSH `layout.selectPanel(panelId)` and teardown clears active panel.
 *   6. Stateful React rendering + fetch stub verifies actual rendered content across surfaces,
 *      zero banned words in rendered text, and Export JSON links to redacted `/report?format=json`.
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

const REAL_DSH_SLOTS = new Set([
  'main',
  'sidebar.panellist',
  'plugins.bundle.config',
  'sidebar.right.pane.tab',
  'sidebar.right.pane.tab.title',
])

function makeStatefulReact() {
  let currentHook = 0
  let hooks = []
  let pendingEffects = []

  const React = {
    Fragment: Symbol.for('react.fragment'),
    createElement(type, props, ...children) {
      const flat = children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false && c !== true)
      return { type, props: { ...(props ?? {}), children: flat.length <= 1 ? flat[0] : flat } }
    },
    useState(init) {
      const idx = currentHook++
      if (!(idx in hooks)) hooks[idx] = typeof init === 'function' ? init() : init
      const setState = val => {
        hooks[idx] = typeof val === 'function' ? val(hooks[idx]) : val
      }
      return [hooks[idx], setState]
    },
    useEffect(fn, deps) {
      const idx = currentHook++
      const prev = hooks[idx]
      const changed = !prev || !deps || deps.some((d, i) => d !== prev[i])
      if (changed) {
        hooks[idx] = deps ?? []
        pendingEffects.push(fn)
      }
    },
    useMemo(fn) {
      return fn()
    },
    useCallback(fn) {
      return fn
    },
    __reset() {
      currentHook = 0
      hooks = []
      pendingEffects = []
    },
    __beginRender() {
      currentHook = 0
      pendingEffects = []
    },
    __flushEffects() {
      const run = pendingEffects.splice(0)
      for (const fn of run) {
        try {
          fn()
        } catch {
          // ignore cleanup in unit harness
        }
      }
    },
  }
  return React
}

function renderTree(node, maxDepth = 20) {
  if (node == null || typeof node === 'boolean' || maxDepth <= 0) return null
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(n => renderTree(n, maxDepth - 1))
  if (typeof node.type === 'function') {
    const out = node.type(node.props ?? {})
    return renderTree(out, maxDepth - 1)
  }
  if (node.type === Symbol.for('react.fragment')) {
    return renderTree(node.props?.children, maxDepth - 1)
  }
  return {
    tag: String(node.type),
    props: node.props ?? {},
    children: renderTree(node.props?.children, maxDepth - 1),
  }
}

function collectText(tree, acc = []) {
  if (tree == null) return acc
  if (typeof tree === 'string') {
    acc.push(tree)
    return acc
  }
  if (Array.isArray(tree)) {
    for (const item of tree) collectText(item, acc)
    return acc
  }
  if (typeof tree === 'object' && tree.children) collectText(tree.children, acc)
  return acc
}

function collectElements(tree, pred, acc = []) {
  if (tree == null) return acc
  if (Array.isArray(tree)) {
    for (const item of tree) collectElements(item, pred, acc)
    return acc
  }
  if (typeof tree === 'object') {
    if (pred(tree)) acc.push(tree)
    if (tree.children) collectElements(tree.children, pred, acc)
  }
  return acc
}

function loadClientModule(fakeReact = makeStatefulReact(), fetchStub = null) {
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
    navigator: { language: 'zh-CN', clipboard: { writeText: async () => {} } },
    sessionStorage: (() => {
      const m = new Map()
      return {
        getItem: k => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: k => m.delete(k),
      }
    })(),
    fetch: fetchStub ?? (async () => ({ ok: true, status: 200, text: async () => '{}', json: async () => ({}), blob: async () => ({}) })),
    EventSource: undefined,
    AbortController,
    TextDecoder,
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
  return { id: loaded.id, mod, sandbox, React: fakeReact }
}

test('模块格式：id 是包名，导出 apply / inject 与 __test__', () => {
  const { id, mod } = loadClientModule()
  assert.equal(id, 'dsh-skill-review')
  assert.equal(typeof mod.apply, 'function')
  assert.deepEqual([...mod.inject], ['slots', 'locale'])
  assert.ok(mod.__test__)
})

test('B5：apply 仅注册 DSH 0.2.2/0.2.3 真实声明的 3 大表面，未声明槽名必抛错，且卸载完整清理', () => {
  const { mod } = loadClientModule()
  const registeredSlots = []
  const injectedSlotNames = []
  const rightTabs = []
  const registeredLocales = []
  const selectedPanels = []
  const warnings = []

  const slotsApi = {
    inject(slotName, factory) {
      if (!REAL_DSH_SLOTS.has(slotName)) {
        throw new Error(`undeclared DSH slot: ${slotName}`)
      }
      injectedSlotNames.push(slotName)
      return factory()
    },
    register(meta, render) {
      if (!REAL_DSH_SLOTS.has(meta?.name)) {
        throw new Error(`undeclared DSH slot: ${meta?.name}`)
      }
      registeredSlots.push({ meta, render })
      return () => {
        const idx = registeredSlots.findIndex(r => r.meta === meta)
        if (idx >= 0) registeredSlots.splice(idx, 1)
      }
    },
  }

  const layoutApi = {
    panelInfo: { getSnapshot: () => ({ activePanelId: 'dsh-skill-review' }) },
    selectPanel(panelId) {
      selectedPanels.push(panelId)
    },
  }

  const ctx = {
    logger: { warn: msg => warnings.push(String(msg)) },
    locale: {
      getLocale: () => ({ active: 'zh-CN' }),
      subscribe: () => () => {},
      register(ns, dict) {
        registeredLocales.push({ ns, langs: Object.keys(dict) })
        return () => {}
      },
    },
    slots: slotsApi,
    inject(deps, fn) {
      if (deps.includes('sidebarRightTabs')) {
        const subDispose = fn({
          slots: slotsApi,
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
      if (key === 'layout') return layoutApi
      return null
    },
    effect(fn) {
      fn()
    },
  }

  const dispose = mod.apply(ctx)
  const slotNames = registeredSlots.map(s => s.meta.name).sort()
  assert.deepEqual(
    slotNames,
    ['main', 'plugins.bundle.config', 'sidebar.panellist', 'sidebar.right.pane.tab', 'sidebar.right.pane.tab.title'],
    '必须只注册真实存在的 DSH 槽位，不得注册不存在的 conversation.session.panel.section',
  )
  assert.ok(injectedSlotNames.includes('main') && injectedSlotNames.includes('sidebar.panellist'), 'main 与 sidebar.panellist 应通过 slots.inject 注册')
  assert.equal(rightTabs.length, 1, '应注册 sidebarRightTabs 条目')
  assert.equal(registeredLocales.length, 1, '应调用 ctx.locale.register 注册词典')
  assert.equal(warnings.length, 0, `正常宿主下不应产生注册警告: ${warnings.join('; ')}`)

  const mainSlot = registeredSlots.find(s => s.meta.name === 'main')
  const sideSlot = registeredSlots.find(s => s.meta.name === 'sidebar.panellist')
  assert.equal(mainSlot.meta.key, sideSlot.meta.id)

  // Deep link from MainWorkspace -> skills-manager must invoke real layout.selectPanel
  const mainEl = mainSlot.render({})
  mainEl.props.onOpenSkillsManager('alpha')
  assert.ok(selectedPanels.includes('skills-manager'), '深链应调用真实宿主 layout.selectPanel("skills-manager")')

  // Deep link from RightSidebarTab -> main audit panel
  const rightSlot = registeredSlots.find(s => s.meta.name === 'sidebar.right.pane.tab')
  const rightEl = rightSlot.render({ sessionId: 'sess-1' })
  rightEl.props.onOpenFullAudit('sess-1')
  assert.ok(selectedPanels.includes('dsh-skill-review'), '右侧栏深链应调用 layout.selectPanel("dsh-skill-review")')

  // Teardown must dispose all slots & deselect active main panel
  dispose()
  assert.equal(registeredSlots.length, 0)
  assert.equal(rightTabs.length, 0)
  assert.equal(selectedPanels[selectedPanels.length - 1], null, '卸载当前激活的 main 面板时应调用 layout.selectPanel(null)')
})

test('CSS 仅使用真实 DSH ui-theme 令牌：无假令牌、零 @keyframes、支持 prefers-reduced-motion', () => {
  const { mod } = loadClientModule()
  const css = mod.__test__.CSS
  for (const realTok of [
    '--dsw-alias-bg-base',
    '--dsw-alias-brand-primary',
    '--dsw-alias-border-l2',
    '--dsw-alias-label-primary',
    '--dsw-alias-label-secondary',
    '--dsw-alias-label-tertiary',
    '--dsw-alias-state-success-primary',
    '--dsw-alias-state-warn-primary',
    '--dsw-alias-state-error-primary',
    '--dsw-font-family',
  ]) {
    assert.ok(css.includes(realTok), `应复用真实 DSH 令牌 ${realTok}`)
  }
  for (const phantomTok of [
    '--dsw-alias-text-primary',
    '--dsw-alias-text-secondary',
    '--dsw-alias-text-tertiary',
    '--dsw-alias-status-success',
    '--dsw-alias-status-warning',
    '--dsw-alias-status-error',
    '--dsw-font-sans',
  ]) {
    assert.ok(!css.includes(phantomTok), `禁止使用不存在的假令牌 ${phantomTok}`)
  }
  assert.ok(!/@keyframes\b/i.test(css), '禁止 @keyframes 持续动画')
  assert.ok(css.includes('prefers-reduced-motion: reduce'), '必须提供 reduced-motion 降级')
  assert.ok(css.includes('container-type: inline-size'), '应使用容器查询适配窄栏与全屏')
})

test('detectLang 遵循 DSH 真实 localeRuntime.getLocale()，双语词典完整对齐且无禁词', () => {
  const { mod } = loadClientModule()
  const { zh, en } = mod.__test__.DICT
  const { detectLang } = mod.__test__

  assert.equal(detectLang({ getLocale: () => ({ active: 'en-US' }) }), 'en')
  assert.equal(detectLang({ getLocale: () => ({ active: 'zh-CN' }) }), 'zh')
  assert.equal(detectLang({ getSnapshot: () => ({ active: 'en' }) }), 'en')

  const zhKeys = Object.keys(zh).sort()
  const enKeys = Object.keys(en).sort()
  assert.deepEqual(enKeys, zhKeys, 'zh 与 en 词典 key 必须一一对应')

  for (const [k, v] of Object.entries(zh)) assertNoBanned(v, `DICT.zh[${k}]`)
  for (const [k, v] of Object.entries(en)) assertNoBanned(v, `DICT.en[${k}]`)

  for (const code of ['catalog', 'load', 'invoke', 'result', 'compact', 'files']) {
    assert.ok(zh[`timeline.${code}`], `缺少中文时间线翻译: timeline.${code}`)
    assert.ok(en[`timeline.${code}`], `缺少英文时间线翻译: timeline.${code}`)
  }
  for (const status of ['in-catalog', 'outside-catalog', 'unobservable']) {
    assert.ok(zh[`catalog.${status}`], `缺少中文目录态翻译: catalog.${status}`)
    assert.ok(en[`catalog.${status}`], `缺少英文目录态翻译: catalog.${status}`)
  }
})

test('有状态渲染与交互断言：主工作台/配置卡正常渲染内容、无禁词，且导出 JSON 指向脱敏 /report?format=json', async () => {
  const fetchCalls = []
  const makeRes = payload => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(payload),
    json: async () => payload,
  })
  const fetchStub = async url => {
    fetchCalls.push(String(url))
    if (String(url).includes('/config')) {
      return makeRes({
        capture: { enabled: true },
        index: { autoRefresh: true, maxSessions: 5000 },
        http: { requireToken: false },
        agentTool: { enabled: false, registered: false },
        ui: { showRightSidebarTab: true },
      })
    }
    return makeRes({
      summary: {
        skills: 2,
        registered: 2,
        counts: { keep: 1, repair: 0, review: 1, observe: 0, unexposed: 0 },
        reviewCatalogChars: 120,
      },
      queues: {
        keep: [{ name: 'alpha', loads: 3, userLoads: 0, exposures: 2, sessions: 2, failures: 0, advice: { disposition: 'keep', reason: 'completed-loads' } }],
        repair: [],
        review: [{ name: 'delta', loads: 0, userLoads: 0, exposures: 5, catalogChars: 120, advice: { disposition: 'review', reason: 'inactive-catalog' } }],
        unexposed: [],
      },
      rules: { minExposureSessions: 5 },
      totals: { skills: 2, injectedChars: 1200 },
    })
  }

  const { mod, React } = loadClientModule(makeStatefulReact(), fetchStub)
  const t = key => mod.__test__.DICT.zh[key] ?? key

  // 1) MainWorkspace renders topbar, nav, settings modal with redacted /report?format=json link
  React.__reset()
  React.__beginRender()
  const tree1 = renderTree(React.createElement(mod.__test__.MainWorkspace, { lang: 'zh', t }))
  const text1 = collectText(tree1).join(' ')
  assert.ok(text1.includes('技能使用效率'), `主工作台应渲染标题，实际：${text1.slice(0, 120)}`)
  assertNoBanned(text1, 'MainWorkspace.render')

  // Open settings modal via clicking settings button and assert Export JSON href
  const buttons = collectElements(tree1, el => el.tag === 'button' && collectText(el).join('').includes('设置'))
  assert.ok(buttons.length > 0, '主工作台应有设置按钮')
  buttons[0].props.onClick()
  React.__beginRender()
  const treeWithModal = renderTree(React.createElement(mod.__test__.MainWorkspace, { lang: 'zh', t }))
  const exportLinks = collectElements(treeWithModal, el => el.tag === 'a' && typeof el.props?.href === 'string')
  const jsonLink = exportLinks.find(el => String(el.props.download ?? '').endsWith('.json'))
  assert.ok(jsonLink, '设置弹窗应有导出 JSON 链接')
  assert.ok(
    jsonLink.props.href.includes('/report?format=json'),
    `B2：导出 JSON 必须指向脱敏 /report?format=json，实际：${jsonLink.props.href}`,
  )
  assert.ok(!jsonLink.props.href.endsWith('/export'), '导出 JSON 不得直连原始 /export')

  // 2) BundleConfigCard fetches /config and renders switches without phantom sessionPanel
  React.__reset()
  React.__beginRender()
  renderTree(React.createElement(mod.__test__.BundleConfigCard, { t }))
  React.__flushEffects()
  await new Promise(r => setTimeout(r, 10))
  React.__beginRender()
  const cfgTree = renderTree(React.createElement(mod.__test__.BundleConfigCard, { t }))
  const cfgText = collectText(cfgTree).join(' ')
  assert.ok(cfgText.includes('旁路事件采集'), '配置卡应渲染旁路采集开关')
  assert.ok(!cfgText.includes('会话面板摘要条'), '配置卡不得包含不存在的会话面板开关')
  assertNoBanned(cfgText, 'BundleConfigCard.render')
  assert.ok(fetchCalls.some(u => u.includes('/config')), '配置卡应调用 /config 接口')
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

test('P1-1：ctx 失活后触发 locale.subscribe / locale/change 回调不抛 inactive context 错误', () => {
  const { mod } = loadClientModule()
  let activeLocale = 'zh-CN'
  let ctxInactive = false
  const subscribers = []
  const localeChangeHandlers = []

  const localeService = {
    getLocale: () => ({ active: activeLocale }),
    subscribe(fn) {
      subscribers.push(fn)
      return () => {
        const i = subscribers.indexOf(fn)
        if (i >= 0) subscribers.splice(i, 1)
      }
    },
    register: () => () => {},
  }

  const registeredSlots = []
  const makeCtx = (withSubscribe) => ({
    get locale() {
      if (ctxInactive) throw new Error('cannot get required service "locale" in inactive context')
      return withSubscribe ? localeService : { getLocale: localeService.getLocale, register: () => () => {} }
    },
    slots: {
      inject: (_name, fn) => fn(),
      register(meta, render) {
        registeredSlots.push({ meta, render })
        return () => {}
      },
    },
    on(ev, fn) {
      if (ev === 'locale/change') localeChangeHandlers.push(fn)
      return () => {}
    },
    get: () => null,
    effect: fn => fn(),
  })

  // Case A: subscribe path — ctx turns inactive right after apply()
  const disposeA = mod.apply(makeCtx(true))
  ctxInactive = true
  activeLocale = 'en-US'
  assert.equal(subscribers.length, 1)
  assert.doesNotThrow(() => subscribers[0](), 'subscribe 回调不得在 ctx 失活后重新读取 ctx.locale')
  const sideA = registeredSlots.find(s => s.meta.name === 'sidebar.panellist')
  assert.equal(sideA.meta.label(), 'Skill Review', '语言切换后翻译器应已切到英文')
  disposeA()

  // Case B: fallback ctx.on('locale/change') path — ctx turns inactive right after apply()
  ctxInactive = false
  activeLocale = 'zh-CN'
  registeredSlots.length = 0
  const disposeB = mod.apply(makeCtx(false))
  ctxInactive = true
  assert.equal(localeChangeHandlers.length, 1)
  assert.doesNotThrow(() => localeChangeHandlers[0]({ active: 'en-US' }), 'locale/change 回退回调不得抛错')
  const sideB = registeredSlots.find(s => s.meta.name === 'sidebar.panellist')
  assert.equal(sideB.meta.label(), 'Skill Review')
  disposeB()
})

test('P1-2：开启 http.requireToken 后，UI 401 展示解锁卡片，解锁后 REST/下载/SSE 全量带 Bearer Token', async () => {
  const seenRequests = []
  const SECRET = 'test-bearer-secret-999'

  const fetchStub = async (url, init = {}) => {
    const headers = init.headers ?? {}
    seenRequests.push({ url: String(url), method: init.method ?? 'GET', auth: headers.authorization ?? headers.Authorization ?? null })
    const auth = headers.authorization ?? headers.Authorization ?? ''
    if (auth !== `Bearer ${SECRET}`) {
      return {
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ error: { code: 'unauthorized', message: '缺少 Bearer token' } }),
        json: async () => ({ error: { code: 'unauthorized', message: '缺少 Bearer token' } }),
      }
    }
    if (String(url).includes('/stream')) {
      let sent = false
      return {
        ok: true,
        status: 200,
        body: {
          getReader() {
            return {
              async read() {
                if (sent) return { done: true, value: undefined }
                sent = true
                return {
                  done: false,
                  value: new TextEncoder().encode('event: indexed\ndata: {"sessions":4}\n\n'),
                }
              },
            }
          },
        },
      }
    }
    if (String(url).includes('/report')) {
      return { ok: true, status: 200, blob: async () => ({ size: 16 }), text: async () => '{}' }
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, summary: { counts: {} }, queues: {}, totals: { skills: 2 } }),
      json: async () => ({ ok: true }),
    }
  }

  const { mod, React } = loadClientModule(makeStatefulReact(), fetchStub)
  const { apiGet, apiPost, apiDownload, setStoredToken, clearStoredToken } = mod.__test__
  const t = key => mod.__test__.DICT.zh[key] ?? key

  // 1) Without token: MainWorkspace hits 401 and renders Token Unlock Card
  clearStoredToken()
  React.__reset()
  React.__beginRender()
  renderTree(React.createElement(mod.__test__.MainWorkspace, { lang: 'zh', t }))
  React.__flushEffects()
  await new Promise(r => setTimeout(r, 15))
  React.__beginRender()
  const lockedTree = renderTree(React.createElement(mod.__test__.MainWorkspace, { lang: 'zh', t }))
  const lockedText = collectText(lockedTree).join(' ')
  assert.ok(lockedText.includes('已开启 Bearer Token 鉴权'), `401 时必须渲染令牌解锁卡片，实际：${lockedText.slice(0, 140)}`)

  // 2) Unlock with Bearer token -> apiGet, apiPost, apiDownload, and authenticated SSE all send Authorization header
  setStoredToken(SECRET)
  const ov = await apiGet('/overview')
  assert.equal(ov.ok, true)
  const postRes = await apiPost('/refresh', { mode: 'incremental' })
  assert.equal(postRes.ok, true)
  await apiDownload('/report?format=json', 'report.json')

  // Verify MainWorkspace authenticated fetch SSE fires with Bearer header
  React.__reset()
  React.__beginRender()
  renderTree(React.createElement(mod.__test__.MainWorkspace, { lang: 'zh', t }))
  React.__flushEffects()
  await new Promise(r => setTimeout(r, 20))

  const authedReqs = seenRequests.filter(r => r.auth === `Bearer ${SECRET}`)
  assert.ok(authedReqs.some(r => r.url.includes('/overview')), 'apiGet 必须带 Authorization: Bearer')
  assert.ok(authedReqs.some(r => r.url.includes('/refresh') && r.method === 'POST'), 'apiPost 必须带 Authorization: Bearer')
  assert.ok(authedReqs.some(r => r.url.includes('/report?format=json')), 'apiDownload 必须带 Authorization: Bearer')
  assert.ok(authedReqs.some(r => r.url.includes('/stream')), '认证 SSE 必须通过 fetch 带 Authorization: Bearer（不进 URL）')
  assert.ok(!seenRequests.some(r => r.url.includes(SECRET)), 'Bearer token 绝不可拼进 URL 查询串')

  clearStoredToken()
  await assert.rejects(() => apiGet('/status'), err => err.status === 401)
})

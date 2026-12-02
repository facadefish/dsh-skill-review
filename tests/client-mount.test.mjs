/**
 * 客户端静态挂载测试：把 `client.js` 丢进 `node:vm`，用假 `window.__ModuleLoader__`
 * 和一个「有真 hook 状态」的假 React 执行它，然后递归调用组件函数渲染。
 *
 * 运行：node --test --test-isolation=none test/client-mount.test.mjs
 *
 * 覆盖：模块格式（id/inject/apply）、两个槽的注册与 key/id 一致、locale 注册、
 * 样式注入、CSS 只用 --dsw-*、文案无禁词、空数据与真实数据各渲染一遍、深链路由、
 * 点「在原会话中打开」会调到 uiWorkspace.openSession。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { boot, snapshot, SESSION_ID } from './helpers/host-harness.mjs'
import { scanBanned } from './helpers/copy-policy.mjs'

const CLIENT_FILE = 'src/client.js'
const NS = 'dsh-skill-review'
const CODE = fs.readFileSync(CLIENT_FILE, 'utf8')

/** 有状态的假 React：每个组件一份槽位，hook 顺序照实记账。 */
function createReact() {
  const store = { byComponent: new Map(), current: null }
  const slotsOf = () => {
    if (!store.current) throw new Error('hook 在组件外被调用')
    return store.current
  }
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: {
        ...(props || {}),
        children: children.length === 0 ? undefined : children.length === 1 ? children[0] : children,
      },
    }),
    Fragment: Symbol.for('react.fragment'),
    useState: (init) => {
      const st = slotsOf()
      const index = st.cursor++
      if (!(index in st.slots)) st.slots[index] = { kind: 'state', value: typeof init === 'function' ? init() : init }
      const slot = st.slots[index]
      return [slot.value, (next) => { slot.value = typeof next === 'function' ? next(slot.value) : next }]
    },
    useEffect: (fn, deps) => {
      const st = slotsOf()
      const index = st.cursor++
      const slot = st.slots[index]
      const same = slot && slot.kind === 'effect' && deps && slot.deps
        && deps.length === slot.deps.length && deps.every((value, k) => Object.is(value, slot.deps[k]))
      if (same) return
      st.slots[index] = { kind: 'effect', deps: deps ? [...deps] : null }
      const cleanup = fn()
      if (typeof cleanup === 'function') st.cleanups.push(cleanup)
    },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useRef: (init) => {
      const st = slotsOf()
      const index = st.cursor++
      if (!(index in st.slots)) st.slots[index] = { kind: 'ref', current: init }
      return st.slots[index]
    },
    __begin: (component) => {
      let st = store.byComponent.get(component)
      if (!st) {
        st = { slots: [], cursor: 0, cleanups: [] }
        store.byComponent.set(component, st)
      }
      st.cursor = 0
      const prev = store.current
      store.current = st
      return prev
    },
    __end: (prev) => { store.current = prev },
  }
  return react
}

/** 递归调用组件函数，收集文本、宿主标签和带 props 的节点。 */
function makeRenderer(react) {
  const state = { text: '', tags: [], nodes: [] }
  function walk(node) {
    if (node === null || node === undefined || node === true || node === false) return
    if (Array.isArray(node)) {
      for (const child of node) walk(child)
      return
    }
    const kind = typeof node
    if (kind === 'string' || kind === 'number') {
      state.text += `${node}\n`
      return
    }
    if (kind !== 'object') return
    const type = node.type
    const props = node.props || {}
    if (typeof type === 'function') {
      const prev = react.__begin(type)
      try {
        walk(type(props))
      } finally {
        react.__end(prev)
      }
      return
    }
    if (typeof type === 'string') {
      state.tags.push(type)
      state.nodes.push({ type, props })
    }
    walk(props.children)
  }
  return { walk, state }
}

const flush = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve()
}

/** vm 里造出来的对象原型与本 realm 不同，比较前先过一遍 JSON。 */
const plain = (value) => JSON.parse(JSON.stringify(value))

/** 在独立的 vm 上下文里执行 client.js，返回模块与桩环境。 */
function loadClient({ hash = '#/overview', fetch: fetchImpl = null } = {}) {
  const react = createReact()
  const loaded = []
  const listeners = []
  const document = {
    head: {
      children: [],
      appendChild(node) {
        this.children.push(node)
      },
      removeChild(node) {
        const index = this.children.indexOf(node)
        if (index >= 0) this.children.splice(index, 1)
      },
    },
    createElement: (tag) => ({
      tagName: tag,
      attrs: {},
      textContent: '',
      style: {},
      setAttribute(key, value) {
        this.attrs[key] = value
      },
      remove() {
        const index = document.head.children.indexOf(this)
        if (index >= 0) document.head.children.splice(index, 1)
      },
    }),
  }
  const location = { hash }
  const sandbox = {
    __ModuleLoader__: { load: (definition) => loaded.push(definition) },
    document,
    location,
    fetch: fetchImpl ?? (() => Promise.reject(new Error('fetch 未桩'))),
    setTimeout,
    clearTimeout,
    console,
    URLSearchParams,
    addEventListener: (type, fn) => listeners.push([type, fn]),
    removeEventListener: () => {},
  }
  const context = vm.createContext(sandbox)
  vm.runInContext('globalThis.window = globalThis; globalThis.self = globalThis;', context)
  vm.runInContext(CODE, context, { filename: 'client.js' })
  assert.equal(loaded.length, 1, 'client.js 应该正好调用一次 __ModuleLoader__.load')
  const definition = loaded[0]
  const exportsObject = definition.factory((id) => {
    if (id === 'react') return react
    throw new Error(`未知模块：${id}`)
  })
  return { definition, exports: exportsObject, test: exportsObject.__test__, react, document, location, listeners }
}

/** 假 ctx：locale/slots/effect 记账，uiWorkspace 可选。 */
function makeClientCtx({ locale = 'zh', workspace = null } = {}) {
  const localeRegistrations = []
  const injections = []
  const registrations = []
  const effects = []
  const ctx = {
    get: (service) => (service === 'uiWorkspace' ? workspace : null),
    locale: {
      bind: (ns) => (key, params) => {
        let text = key
        for (const item of localeRegistrations) {
          if (item.ns !== ns) continue
          const dict = item.dicts[locale]
          if (dict && Object.prototype.hasOwnProperty.call(dict, key)) text = dict[key]
        }
        if (params) {
          for (const [name, value] of Object.entries(params)) text = text.split(`{${name}}`).join(String(value))
        }
        return text
      },
      register: (ns, dicts) => {
        localeRegistrations.push({ ns, dicts })
        return () => {}
      },
    },
    slots: {
      inject: (slot, factory) => {
        injections.push({ slot, unregister: factory() })
      },
      register: (options, component) => {
        registrations.push({ options, component })
        return () => {}
      },
    },
    effect: (body, label) => {
      const disposer = body()
      effects.push({ label, dispose: typeof disposer === 'function' ? disposer : null })
      return () => {}
    },
  }
  return { ctx, localeRegistrations, injections, registrations, effects }
}

function fetchFrom(data) {
  const prefix = '/api/dsh-skill-review'
  return async (url) => {
    const raw = String(url)
    const withoutPrefix = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
    const key = withoutPrefix.split('?')[0].replace(/^\//, '')
    if (!Object.prototype.hasOwnProperty.call(data, key)) {
      return { ok: false, status: 404, json: async () => ({ error: { code: 'not_found', message: '没有这个接口' } }) }
    }
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(data[key])) }
  }
}

const EMPTY_DATA = {
  status: {
    plugin: NS,
    version: '0.2.0',
    schemaVersion: 2,
    dataDir: '.tmp/empty',
    sessionsRoot: '.tmp/empty/sessions',
    capture: { enabled: true, lines: 0, sessions: 0, errors: 0 },
    index: { state: 'ready', indexed: 0, skills: 0, totals: { sessions: 0, skills: 0, loads: 0 } },
    ai: { enabled: false, model: null, modelWired: false },
    registry: { hash: null, skills: 0 },
  },
  overview: {
    filters: {},
    kpis: {},
    labels: {},
    trend: [],
    phases: [],
    taskTypes: [],
    topSkills: [],
    untriggered: [],
    projects: [],
    summary: '0 个会话、0 个技能出现候选目录；触发 0 次、加载 0 次（失败 0 次）。',
    totals: { sessions: 0, skills: 0, loads: 0, userLoads: 0, failures: 0, chars: 0, injectedChars: 0 },
    builtAt: 0,
  },
  skills: { rows: [], total: 0, sort: 'loads', builtAt: 0, labels: { exposures: '目录里出现过这个名字的会话数', sessions: '真正加载过它的会话数' } },
  sessions: { rows: [], total: 0, builtAt: 0 },
}

function renderRoute(client, renderer, hash) {
  client.location.hash = hash
  for (const [type, fn] of client.listeners) if (type === 'hashchange') fn()
  renderer.state.text = ''
  renderer.state.nodes = []
  renderer.walk(client.react.createElement(client.test.MainView, {}))
  return renderer.state
}

function renderOnce(client, component, props) {
  const renderer = makeRenderer(client.react)
  renderer.walk(client.react.createElement(component, props || {}))
  return { renderer, state: renderer.state }
}

test('模块格式：id 是包名，导出 apply/inject 与 __test__', () => {
  const client = loadClient()
  assert.equal(client.definition.id, NS)
  assert.equal(typeof client.definition.factory, 'function')
  assert.equal(typeof client.exports.apply, 'function')
  assert.deepEqual(plain(client.exports.inject), ['slots', 'locale'])
  for (const key of ['DICT', 'CSS', 'parseHash', 'MainView', 'SidebarIcon', 'Settings', 'OverviewView', 'SkillsView', 'SkillView', 'SessionsView', 'SessionView', 'InstanceView', 'rateText', 'fmt', 'api']) {
    assert.ok(key in client.test, `__test__ 应导出 ${key}`)
  }
})

test('apply 注册两个槽，main.key 与 sidebar.panellist.id 一致', () => {
  const client = loadClient()
  const env = makeClientCtx()
  client.exports.apply(env.ctx)

  assert.deepEqual(env.injections.map((item) => item.slot), ['main', 'sidebar.panellist'])
  assert.equal(env.registrations.length, 2)
  const main = env.registrations[0]
  const sidebar = env.registrations[1]
  assert.equal(main.options.name, 'main')
  assert.equal(main.options.key, NS)
  assert.equal(sidebar.options.name, 'sidebar.panellist')
  assert.equal(sidebar.options.id, NS)
  assert.equal(main.options.key, sidebar.options.id, 'main 的 key 必须等于侧栏的 id')
  assert.equal(sidebar.options.order, 30)
  assert.equal(sidebar.options.locale, NS)
  assert.equal(typeof sidebar.options.label, 'function')
  assert.equal(sidebar.options.label(), '技能使用')
  assert.equal(typeof main.component, 'function')
  assert.equal(typeof sidebar.component, 'function')

  // locale 注册与样式注入
  assert.equal(env.localeRegistrations.length, 1)
  assert.equal(env.localeRegistrations[0].ns, NS)
  assert.deepEqual(Object.keys(env.localeRegistrations[0].dicts).sort(), ['en', 'zh'])
  assert.equal(env.effects.length, 2)
  assert.equal(client.document.head.children.length, 1)
  const style = client.document.head.children[0]
  assert.equal(style.attrs['data-plugin'], NS)
  assert.equal(style.textContent, client.test.CSS)
  // disposer 能撤销样式（宿主卸载插件时走这条）
  env.effects[1].dispose()
  assert.equal(client.document.head.children.length, 0)
})

test('CSS 只用 --dsw-* / --dsi-* 变量，裸色值只允许出现在 dsi-palette 块内', () => {
  const client = loadClient()
  const css = client.test.CSS
  const variables = [...css.matchAll(/var\(\s*(--[A-Za-z0-9-]+)\s*\)/g)].map((match) => match[1])
  assert.ok(variables.length > 0, 'CSS 应该有主题变量')
  for (const name of variables) {
    assert.ok(name.startsWith('--dsw-') || name.startsWith('--dsi-'), `只允许 --dsw-* / --dsi-* 变量，发现 ${name}`)
  }
  // 方案八：纸色无法由宿主 token 精确还原，因此允许在 dsi-palette 块内写裸色值；
  // 块外仍只允许变量，避免颜色散落到各个选择器里各改各的。
  const paletteRe = /\/\*\s*dsi-palette:start\s*\*\/([\s\S]*?)\/\*\s*dsi-palette:end\s*\*\//g
  const palettes = [...css.matchAll(paletteRe)].map((match) => match[1])
  assert.ok(palettes.length >= 2, '应有浅色与深色两块 dsi-palette 调色板')
  const outsidePalette = css.replace(paletteRe, '')
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(outsidePalette), '调色板之外不应出现十六进制色值')
  assert.ok(!/(?:^|[\s:(])(?:rgb|rgba|hsl|hsla)\(/i.test(outsidePalette), '调色板之外不应出现 rgb/hsl 色值')
  // 统一动效契约：只有 hover/按压过渡，没有持续动画；并尊重系统减少动态偏好。
  assert.ok(!/@keyframes/.test(css), 'CSS 不应出现 @keyframes')
  assert.match(css, /prefers-reduced-motion:\s*reduce/, 'CSS 应提供 prefers-reduced-motion 降级')
})

test('墙上的文字在浅色与深色调色板都满足对比度', () => {
  const client = loadClient()
  const css = client.test.CSS
  const blocks = [...css.matchAll(/\/\*\s*dsi-palette:start\s*\*\/([\s\S]*?)\/\*\s*dsi-palette:end\s*\*\//g)].map((match) => match[1])
  assert.ok(blocks.length >= 2, '应有浅色与深色两块 dsi-palette 调色板')
  const read = (block, name) => {
    const match = block.match(new RegExp('--' + name + '\\s*:\\s*(#[0-9a-fA-F]{6})'))
    return match ? match[1] : null
  }
  const luminance = (hex) => {
    const channels = [0, 2, 4].map((offset) => parseInt(hex.slice(1 + offset, 3 + offset), 16) / 255)
      .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  }
  const contrast = (a, b) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (high + 0.05) / (low + 0.05)
  }
  for (const block of blocks) {
    const wall = read(block, 'dsi-wall')
    const ink = read(block, 'dsi-wall-ink')
    const ink2 = read(block, 'dsi-wall-ink-2')
    assert.ok(wall && ink && ink2, '每个调色板都应有 --dsi-wall / --dsi-wall-ink / --dsi-wall-ink-2')
    assert.ok(contrast(wall, ink) >= 4.5, `墙上标题对比度不足：${wall} / ${ink}`)
    assert.ok(contrast(wall, ink2) >= 4.5, `墙上辅助文字对比度不足：${wall} / ${ink2}`)
  }
})

test('文案禁令：字典、CSS、渲染出来的文本都不含禁词', async () => {
  const client = loadClient()
  const env = makeClientCtx()
  client.exports.apply(env.ctx)
  const surfaces = {
    'zh 字典': JSON.stringify(client.test.DICT.zh),
    'en 字典': JSON.stringify(client.test.DICT.en),
    CSS: client.test.CSS,
  }
  for (const [where, text] of Object.entries(surfaces)) {
    assert.deepEqual(scanBanned(text), [], `${where} 出现禁词`)
  }

  // 渲染一遍再把文本也扫一次（空数据路径）
  const data = EMPTY_DATA
  const withFetch = loadClientWith({ data })
  const state = await renderEmpty(withFetch)
  assert.deepEqual(scanBanned(state.text), [], '空数据渲染文本出现禁词')
})

function loadClientWith({ data, hash = '#/overview', workspace = null } = {}) {
  const client = loadClient({ hash, fetch: fetchFrom(data) })
  const env = makeClientCtx({ workspace })
  client.exports.apply(env.ctx)
  client.env = env
  return client
}

async function renderEmpty(client, routes = ['#/overview', '#/skills', '#/sessions']) {
  const renderer = makeRenderer(client.react)
  const seen = []
  for (const hash of routes) {
    renderRoute(client, renderer, hash)
    await flush()
    const state = renderRoute(client, renderer, hash)
    await flush()
    seen.push({ hash, text: renderRoute(client, renderer, hash).text })
    assert.ok(state.text.trim().length > 0, `${hash} 应该渲染出东西`)
  }
  return { text: seen.map((item) => item.text).join('\n'), seen }
}

test('parseHash 认六条深链，未知回落总览', () => {
  const client = loadClient()
  const parse = (hash) => plain(client.test.parseHash(hash))
  assert.deepEqual(parse('#/overview'), { name: 'overview', params: {} })
  assert.deepEqual(parse('#/skills?sort=loads'), { name: 'skills', params: { sort: 'loads' } })
  assert.deepEqual(parse('#/skill/genui'), { name: 'skill', skill: 'genui', params: {} })
  assert.deepEqual(parse('#/sessions'), { name: 'sessions', params: {} })
  assert.deepEqual(parse('#/session/session-abc'), { name: 'session', session: 'session-abc', params: {} })
  assert.deepEqual(parse('#/instance/session-abc/i-4'), { name: 'instance', session: 'session-abc', instance: 'i-4', params: {} })
  assert.equal(parse('#/nope').name, 'overview')
  assert.equal(parse('').name, 'overview')
  assert.equal(parse(null).name, 'overview')
})

test('空数据渲染：不抛错、出现空状态文案、无禁词', async () => {
  const client = loadClientWith({ data: EMPTY_DATA })
  const { text } = await renderEmpty(client)
  assert.ok(scanBanned(text).length === 0, '空数据渲染出现禁词')
  assert.ok(text.includes('技能使用事实页'), '标题应在')
  assert.ok(text.includes('还没有会话数据') || text.includes('没有符合筛选条件的记录'), `空数据应有空状态文案，实际文本：\n${text.slice(0, 400)}`)
})

test('真实数据渲染：四层视图都出内容、无禁词、深链逐条走通', async (t) => {
  const host = await boot({ root: '.tmp/client-mount' })
  t.after(() => host.handle.stop())
  const data = await snapshot(host.handle)
  host.handle.stop()

  const client = loadClientWith({ data, hash: '#/overview' })
  const renderer = makeRenderer(client.react)

  const expectations = [
    ['#/overview', ['技能使用事实页', '个会话']],
    ['#/skills', ['alpha']],
    ['#/skill/alpha', ['触发率', '曝光会话']],
    ['#/sessions', ['smoke']],
    [`#/session/${SESSION_ID}`, ['时间线']],
    [`#/instance/${SESSION_ID}/${data.instanceId}`, ['触发', '加载', '证据']],
  ]

  let all = ''
  for (const [hash, markers] of expectations) {
    renderRoute(client, renderer, hash)
    await flush()
    const state = renderRoute(client, renderer, hash)
    await flush()
    const finalState = renderRoute(client, renderer, hash)
    await flush()
    all += `${finalState.text}\n`
    for (const marker of markers) {
      assert.ok(finalState.text.includes(marker), `${hash} 应包含「${marker}」，实际：\n${finalState.text.slice(0, 500)}`)
    }
    assert.ok(state.text.length > 0)
  }
  assert.deepEqual(scanBanned(all), [], '真实数据渲染出现禁词')
  assert.ok(all.includes('smoke'), '会话项目名应在文本里')
  assert.ok(all.includes('alpha'), '技能名应在文本里')

  // 证据档位必须处处可见
  assert.ok(all.includes('直接记录'), '至少要出现「直接记录」档位')
})

test('主视图点「在原会话中打开」会调 uiWorkspace.openSession', async (t) => {
  const calls = []
  const workspace = { openSession: (id) => calls.push(id) }
  const host = await boot({ root: '.tmp/client-mount-ws' })
  t.after(() => host.handle.stop())
  const data = await snapshot(host.handle)
  host.handle.stop()

  const client = loadClientWith({ data, hash: `#/instance/${data.sessionId}/${data.instanceId}`, workspace })
  const renderer = makeRenderer(client.react)
  renderRoute(client, renderer, `#/instance/${data.sessionId}/${data.instanceId}`)
  await flush()
  const state = renderRoute(client, renderer, `#/instance/${data.sessionId}/${data.instanceId}`)
  await flush()

  const button = state.nodes.find((node) => typeof node.props.onClick === 'function'
    && JSON.stringify(node.props.children).includes('在原会话中打开'))
  assert.ok(button, '实例页应该有「在原会话中打开」按钮')
  button.props.onClick()
  assert.deepEqual(calls, [data.sessionId])
})

test('六视图各自带语义类，样式不再靠结构选择器猜页面', () => {
  const css = loadClientWith({ data: EMPTY_DATA }).test.CSS
  for (const name of ['overview', 'skills', 'skill', 'sessions', 'session', 'instance']) {
    assert.ok(css.includes(`.dsi-view--${name}`), `CSS 里应有 .dsi-view--${name}`)
  }
  // 页面识别从「看子节点长什么样」改成「看根节点写着什么」，结构选择器应当一个不剩。
  assert.equal(/:has\(> \.dsi-toolbar\)/.test(css), false)
  assert.equal(/:has\(> \.dsi-timeline\)/.test(css), false)
  assert.equal(/:has\(> \.dsi-more\)/.test(css), false)

  for (const kind of ['inference', 'estimate', 'association', 'missing']) {
    assert.ok(css.includes(`[data-kind="${kind}"]`), `CSS 应能按证据类型上色：${kind}`)
  }
  for (const reason of ['not-captured', 'unobservable']) {
    assert.ok(css.includes(`[data-reason="${reason}"]`), `CSS 应能按缺失原因上色：${reason}`)
  }
  assert.equal(/\[data-tier=/.test(css), false, '旧的中文档位选择器应当已删除')
})

test('客户端不再包含 AI 归纳与任务分类入口', () => {
  for (const banned of ['/ai/summarize', 'taskTypes', 'classify', 'sourceTier']) {
    assert.equal(CODE.includes(banned), false, `客户端不该再出现 ${banned}`)
  }
})

test('侧栏图标与设置面板渲染：不抛错、props 缺省也有宽度', () => {
  const client = loadClientWith({ data: EMPTY_DATA })
  const icon = renderOnce(client, client.test.SidebarIcon, { size: 22 })
  assert.ok(icon.state.tags.includes('svg'))
  assert.equal(icon.renderer.state.nodes[0].props.width, 22)

  const bare = renderOnce(client, client.test.SidebarIcon, {})
  assert.equal(bare.renderer.state.nodes[0].props.width, 18)

  const settings = renderOnce(client, client.test.Settings, { status: EMPTY_DATA.status })
  assert.ok(settings.state.text.includes('旁路采集'))
  assert.ok(settings.state.text.includes('索引状态'))
  assert.deepEqual(scanBanned(settings.state.text), [])

  const empty = renderOnce(client, client.test.Settings, {})
  assert.ok(empty.state.text.includes('不可获得') || empty.state.text.includes('不可观察'))
})

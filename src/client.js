/**
 * dsh-skill-review —— Web 客户端（零构建，手写 __ModuleLoader__ 模块）。
 *
 * ── 它是怎么被加载的 ────────────────────────────────────────────────
 * 宿主在页面里内置了 `window.__ModuleLoader__`。浏览器按 `dsh.client` 的声明
 * 拉到这个文件后，直接执行 `load({id, factory})`；`factory(require)` 返回的
 * 对象就是 Cordis 插件（`apply` + `inject`）。这里不经过打包器，所以：
 *   • 不能写 JSX，一律用 `React.createElement`（别名 h）；
 *   • 只能 require 浏览器模块表里已有的东西，本文件只 require('react')；
 *   • 样式不能 import，只能拼一段 CSS 字符串在 apply 里注入 <style>。
 *
 * ── 数据从哪来 ──────────────────────────────────────────────────────
 * 客户端**不读文件、不碰会话日志**。每个视图只向宿主插件发一个同源请求：
 *   #/overview                 GET /overview
 *   #/skills                   GET /skills?sort=loads|sessions|exposures|failures|name
 *   #/skill/<name>             GET /skill?name=<name>
 *   #/sessions                 GET /sessions
 *   #/session/<sessionId>      GET /session?id=<id>
 *   #/instance/<sid>/<iid>     GET /instance?session=<sid>&id=<iid>
 * 宿主把「日志 → 实例 → 聚合」算完再返回；前端只负责排版，不做二次计算。
 * 唯一的例外是纯展示的派生（比如把实例的 repeat 数出来），这种计算不产生
 * 新的口径，只在页面上做。
 *
 * ── 一个页面的结构 ──────────────────────────────────────────────────
 *   MainView（外壳：标题/导航/刷新/设置抽屉）
 *     ├─ OverviewView    总览
 *     ├─ SkillsView      技能列表
 *     ├─ SkillView       单技能画像 + 实例列表
 *     ├─ SessionsView    会话列表
 *     ├─ SessionView     单会话轨迹 + 时间线 + 空白段
 *     └─ InstanceView    单次实例（五段证据）
 *   基础组件：Card / Kpi / Table / List / Bar / Evidence / Badge / Link / Empty。
 *
 * ── 两个约定，读代码时先记住 ────────────────────────────────────────
 * 1. **缺数据不写 0**：null/undefined 统一显示「不可获得」，避免把「没记录」
 *    误读成「记录了 0 次」。证据（`evidence` 对象，英文代码 kind/source/reason）
 *    由接口给，客户端只按代码选文案和颜色，不重新判断。
 * 2. **文案不写因果**：模板句里不出现「导致/带来/促成/因为/所以/证明」，
 *    只陈述「什么时候发生了什么」。禁词规则在 `tests/helpers/copy-policy.mjs`。
 *
 * ── 建议的阅读顺序 ──────────────────────────────────────────────────
 * DICT（文案）→ 基础组件 → 一个视图（推荐 SkillView）→ MainView → apply。
 */
window.__ModuleLoader__.load({
  id: 'dsh-skill-review',
  factory: require => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement
    const useState = React.useState
    const useEffect = React.useEffect
    const useMemo = React.useMemo
    const useCallback = React.useCallback

    const NS = 'dsh-skill-review'
    const ID = 'dsh-skill-review'
    const API = '/api/dsh-skill-review'
    // inject 声明的是「工厂到达顺序」：先等 slots 与 locale 两个服务可用，
    // apply 才会被调用。浏览器模块表里的 react 属于基线，不用写进 inject。
    const inject = ['slots', 'locale']

    /**
     * 全部可见文案。键名是稳定契约（测试会按 key 断言），中英各一份；
     * 语言由宿主当前 locale 决定，`t(key)` 在 apply 里绑定。
     * 新增文案必须同时补 zh 和 en，否则英文界面会退化成键名。
     */
    const DICT = {
      zh: {
        'nav.title': '技能使用',
        'app.title': '技能使用事实页',
        'app.subtitle': '每一层都能回到会话日志里的原始事件',
        'action.refresh': '刷新索引',
        'action.reload': '重新载入',
        'action.export': '导出 JSON',
        'action.openSession': '在原会话中打开',
        'action.settings': '设置',
        'action.back': '返回',
        'action.search': '筛选',
        'state.loading': '读取中…',
        'state.empty': '还没有会话数据，点刷新开始索引',
        'state.emptyFilter': '没有符合筛选条件的记录',
        'state.error': '读取失败',
        'state.indexing': '正在建立索引…',
        'label.sessions': '会话',
        'label.skills': '技能',
        'label.loads': '加载',
        'label.userLoads': '显式调用',
        'label.failures': '失败',
        'label.duplicates': '重复',
        'label.catalogMessages': '目录消息',
        'label.catalogRevisions': '目录版本',
        'label.catalogChars': '目录字符',
        'label.triggerRate': '触发率',
        'label.failureRate': '失败率',
        'label.exposures': '曝光会话',
        'label.triggeredSessions': '触发会话',
        'label.triggeredAny': '触发会话（含目录外）',
        'label.triggeredInCatalog': '目录内触发会话',
        'hint.triggeredInCatalog': '只算目录里有这个技能时的会话',
        'label.turns': '轮次',
        'label.session': '会话',
        'label.instance': '实例',
        'label.trigger': '触发方式',
        'label.chars': '字符',
        'label.result': '结果',
        'label.item': '项',
        'label.value': '值',
        'label.name': '名称',
        'label.charsAvg': '注入字符均值',
        'label.tokensAvg': '注入 token 均值（估算）',
        'label.howNumbers': '这一页的数字怎么来的',
        'label.indexState': '索引状态',
        'label.moreNumbers': '更多数字',
        'label.touchedOnly': '只看加载过的',
        'label.touchedSkillsOnly': '只看加载过技能的',
        'nav.overview': '总览',
        'nav.skills': '技能',
        'nav.sessions': '会话',
        'state.neverLoaded': '未加载过',
        'state.sourceUnknown': '来源未记录',
        'state.unnamedProject': '未命名项目',
        'state.searchPlaceholder': '按标题 / 项目 / 会话 id 筛选',
        'state.unknownReason': '未知原因',
        'state.unavailable': '不可获得',
        'state.captureWritten': '已写',
        'state.indexed': '已索引',
        'label.lines': '行',
        'label.turnsUnit': '轮',
        'state.exposedSessions': '个会话曝光',
        'badge.model': '模型调用',
        'badge.ok': '成功',
        'badge.incomplete': '未完成',
        'badge.mainSession': '主会话',
        'action.allSkills': '全部技能 →',
        'action.allSessions': '全部会话 →',
        'label.project': '项目',
        'label.tier': '证据',
        'label.trend': '按周',
        'label.sources': '来源',
        'label.catalogStatus': '目录状态',
        'catalog.in-catalog': '目录内',
        'catalog.outside-catalog': '目录外',
        'catalog.unobservable': '不可观察',
        'label.capture': '采集覆盖',
        'evidence.kind.fact': '直接记录',
        'evidence.kind.association': '关联行为',
        'evidence.kind.inference': '推定',
        'evidence.kind.estimate': '估算',
        'evidence.kind.missing': '缺失',
        'evidence.reason.not-captured': '当时未采集',
        'evidence.reason.unobservable': '不可观察',
        'evidence.reason.unavailable': '不可获得',
        'label.topSkills': '加载最多的技能',
        'label.untriggered': '曝光但没触发',
        'label.coParticipants': '同会话一起加载',
        'label.timeline': '时间线',
        'label.instances': '使用实例',
        'label.blanks': '空白段',
        'badge.duplicate': '重复加载',
        'badge.failure': '失败',
        'badge.subagent': '子代理',
        'badge.user': '用户显式调用',
        'settings.capture': '旁路采集',
        'settings.on': '开',
        'settings.off': '关',
        'settings.note': '取值来自插件配置，改配置需要编辑插件条目后重启宿主。',
      },
      en: {
        'nav.title': 'Skill usage',
        'app.title': 'Skill usage facts',
        'app.subtitle': 'Every level drills back to raw session events',
        'action.refresh': 'Refresh index',
        'action.reload': 'Reload',
        'action.export': 'Export JSON',
        'action.openSession': 'Open original session',
        'action.settings': 'Settings',
        'action.back': 'Back',
        'action.search': 'Filter',
        'state.loading': 'Loading…',
        'state.empty': 'No session data yet. Press refresh to index.',
        'state.emptyFilter': 'No rows match the filter',
        'state.error': 'Request failed',
        'state.indexing': 'Building the index…',
        'label.sessions': 'Sessions',
        'label.skills': 'Skills',
        'label.loads': 'Loads',
        'label.userLoads': 'Explicit calls',
        'label.failures': 'Failures',
        'label.duplicates': 'Duplicates',
        'label.catalogMessages': 'Catalog messages',
        'label.catalogRevisions': 'Catalog revisions',
        'label.catalogChars': 'Catalog chars',
        'label.triggerRate': 'Trigger rate',
        'label.failureRate': 'Failure rate',
        'label.exposures': 'Exposed sessions',
        'label.triggeredSessions': 'Triggered sessions',
        'label.triggeredAny': 'Triggered (incl. outside catalog)',
        'label.triggeredInCatalog': 'Triggered in catalog',
        'hint.triggeredInCatalog': 'Counts only sessions whose catalog listed this skill',
        'label.turns': 'Turns',
        'label.session': 'Session',
        'label.instance': 'Instance',
        'label.trigger': 'Trigger',
        'label.chars': 'Chars',
        'label.result': 'Result',
        'label.item': 'Item',
        'label.value': 'Value',
        'label.name': 'Name',
        'label.charsAvg': 'Mean injected chars',
        'label.tokensAvg': 'Mean injected tokens (est.)',
        'label.howNumbers': 'Where these numbers come from',
        'label.indexState': 'Index state',
        'label.moreNumbers': 'More numbers',
        'label.touchedOnly': 'Loaded only',
        'label.touchedSkillsOnly': 'Loaded a skill only',
        'nav.overview': 'Overview',
        'nav.skills': 'Skills',
        'nav.sessions': 'Sessions',
        'state.neverLoaded': 'Never loaded',
        'state.sourceUnknown': 'Source not recorded',
        'state.unnamedProject': 'Unnamed project',
        'state.searchPlaceholder': 'Filter by title, project or session id',
        'state.unknownReason': 'unknown reason',
        'state.unavailable': 'Unavailable',
        'state.captureWritten': 'Written',
        'state.indexed': 'Indexed',
        'label.lines': 'lines',
        'label.turnsUnit': 'turn(s)',
        'state.exposedSessions': 'exposed sessions',
        'badge.model': 'Model call',
        'badge.ok': 'OK',
        'badge.incomplete': 'Incomplete',
        'badge.mainSession': 'Main session',
        'action.allSkills': 'All skills →',
        'action.allSessions': 'All sessions →',
        'label.project': 'Project',
        'label.tier': 'Evidence',
        'label.trend': 'By week',
        'label.sources': 'Sources',
        'label.catalogStatus': 'Catalog state',
        'catalog.in-catalog': 'In catalog',
        'catalog.outside-catalog': 'Outside catalog',
        'catalog.unobservable': 'Unobservable',
        'label.capture': 'Capture coverage',
        'evidence.kind.fact': 'Fact',
        'evidence.kind.association': 'Associated',
        'evidence.kind.inference': 'Inferred',
        'evidence.kind.estimate': 'Estimated',
        'evidence.kind.missing': 'Missing',
        'evidence.reason.not-captured': 'Not captured',
        'evidence.reason.unobservable': 'Unobservable',
        'evidence.reason.unavailable': 'Unavailable',
        'label.topSkills': 'Most loaded skills',
        'label.untriggered': 'Exposed, never loaded',
        'label.coParticipants': 'Loaded in the same session',
        'label.timeline': 'Timeline',
        'label.instances': 'Usage instances',
        'label.blanks': 'Blank stretches',
        'badge.duplicate': 'Duplicate load',
        'badge.failure': 'Failed',
        'badge.subagent': 'Subagent',
        'badge.user': 'Explicit call',
        'settings.capture': 'Side-channel capture',
        'settings.on': 'on',
        'settings.off': 'off',
        'settings.note': 'Values come from plugin config; edit the plugin entry and restart the host to change them.',
      },
    }

    // T 是「当前语言的取词函数」，由 apply() 在插件启动时绑定；在此之前
    // 调用会退化为返回键名（只可能发生在测试里，生产不会）。
    let T = key => key
    // 宿主会话工作区服务（可选）。有它就能「在原会话中打开」，没有时页面
    // 仍可正常浏览，只是按钮点了没反应——这是刻意的降级，不报错。
    let WORKSPACE = null

    /**
     * 数字的标准写法：null/undefined/NaN 一律「不可获得」。
     * 为什么不写 0：0 是一个事实（记录了 0 次），null 是「日志里没有这个字段」，
     * 两者在验收里含义不同，混用会把「不可观察」说成「没发生」。
     */
    function fmt(value, fallback = T('evidence.reason.unavailable')) {
      if (value === null || value === undefined) return fallback
      if (typeof value === 'number') return Number.isFinite(value) ? String(value) : fallback
      return String(value)
    }

    function fmtTime(epoch) {
      if (typeof epoch !== 'number' || !Number.isFinite(epoch)) return '不可获得'
      try {
        return new Date(epoch).toLocaleString()
      } catch {
        return '不可获得'
      }
    }

    /**
     * 比率一律显示成「分子 ÷ 分母 = 百分比」，而不是光秃秃一个百分数。
     * 触发率的分母有两种（目录曝光 vs 全部技能），不把分子分母写出来，
     * 读的人没法判断这个数到底在比什么。
     */
    function rateText(rate) {
      if (!rate || typeof rate.value !== 'number' || !Number.isFinite(rate.value)) {
        return rate ? `${rate.numerator ?? 0} ÷ ${rate.denominator ?? 0}` : T('state.unavailable')
      }
      const pct = Math.round(rate.value * 1000) / 10
      return `${rate.numerator} ÷ ${rate.denominator} = ${pct}%`
    }

    /**
     * 同源请求封装。后端错误体固定是 `{error:{code,message}}`，这里把它
     * 转成 Error 并保留 code/status，视图层只需要决定「整页报错还是局部提示」。
     * 用 globalThis.fetch 而不是注入：浏览器环境里它一定存在，写死反而少一个依赖。
     */
    function api(path, init) {
      const doFetch = globalThis.fetch
      if (typeof doFetch !== 'function') return Promise.reject(new Error('fetch 不可用'))
      return doFetch(API + path, init).then(response => response.json().then(body => {
        if (!response.ok) {
          const error = new Error(body && body.error ? body.error.message : `HTTP ${response.status}`)
          error.code = body && body.error ? body.error.code : 'http_error'
          error.status = response.status
          throw error
        }
        return body
      }))
    }

    /**
     * 把 `#/a/b?x=1` 拆成 `{name, ...段, params}`。为什么用 hash 而不是
     * 宿主路由：插件页面挂在 `main` 槽里，刷新不能丢当前层级，hash 是唯一
     * 不需要改宿主 URL 方案就能深链的写法。非法路径一律回退到总览。
     *
     * 路由文法（与宿主 API 一一对应）：
     *   #/overview | #/skills | #/sessions
     *   #/skill/<encodeURIComponent(name)>
     *   #/session/<id>
     *   #/instance/<sessionId>/<instanceId>
     */
    function parseHash(hash) {
      const raw = String(hash === null || hash === undefined ? '' : hash).replace(/^#/, '')
      const cut = raw.indexOf('?')
      const pathPart = cut >= 0 ? raw.slice(0, cut) : raw
      const queryPart = cut >= 0 ? raw.slice(cut + 1) : ''
      const params = {}
      if (queryPart) {
        for (const pair of new URLSearchParams(queryPart)) params[pair[0]] = pair[1]
      }
      const segs = pathPart.split('/').filter(Boolean)
      const head = segs[0] || 'overview'
      const dec = value => {
        try {
          return decodeURIComponent(value || '')
        } catch {
          return value || ''
        }
      }
      if (head === 'skill') return { name: 'skill', skill: dec(segs[1]), params }
      if (head === 'session') return { name: 'session', session: dec(segs[1]), params }
      if (head === 'instance') {
        return { name: 'instance', session: dec(segs[1]), instance: dec(segs[2]), params }
      }
      if (head === 'skills' || head === 'sessions' || head === 'overview') return { name: head, params }
      return { name: 'overview', params }
    }

    function navigate(hash) {
      if (globalThis.location) globalThis.location.hash = hash
    }

    function useRoute() {
      const [route, setRoute] = useState(() => parseHash(globalThis.location && globalThis.location.hash))
      useEffect(() => {
        const target = globalThis
        if (typeof target.addEventListener !== 'function') return undefined
        const onChange = () => setRoute(parseHash(target.location && target.location.hash))
        target.addEventListener('hashchange', onChange)
        return () => target.removeEventListener('hashchange', onChange)
      }, [])
      return route
    }

    /**
     * 视图取数的唯一入口。三个容易踩的点：
     * 1. `deps` 变了才重新请求；不传就等价于只按 path 请求一次。
     * 2. 请求回来时组件可能已经卸载，用 `live` 标记丢弃过期的 setState。
     * 3. 重新请求时保留上一份 `data`，页面不会闪回空白（loading 与 data 同时存在）。
     */
    function useApi(path, deps) {
      const [state, setState] = useState({ loading: true, data: null, error: null })
      useEffect(() => {
        let live = true
        if (!path) {
          setState({ loading: false, data: null, error: null })
          return () => { live = false }
        }
        setState(previous => ({ loading: true, data: previous.data, error: null }))
        api(path).then(data => {
          if (live) setState({ loading: false, data, error: null })
        }).catch(error => {
          if (live) setState({ loading: false, data: null, error })
        })
        return () => { live = false }
      }, deps || [path])
      return state
    }

    // ---------- 基础组件 ----------
    // 这一层只负责「长得一样」，不碰数据形状。视图里出现重复的卡片/表格/
    // 空状态时，先看能不能落到这里，避免每个页面各写一套。

    /**
     * 证据小标签。输入是接口给的稳定代码 `{kind, source, reason, at}`，
     * 不是中文字面量：文案由字典决定，样式由 data-kind / data-reason 决定，
     * 两边都不依赖另一边的拼写。
     */
    function Evidence(props) {
      const value = props.value
      if (!value || !value.kind) return null
      const key = value.kind === 'missing' ? `evidence.reason.${value.reason}` : `evidence.kind.${value.kind}`
      return h('span', {
        className: 'dsi-evidence',
        'data-kind': value.kind,
        'data-reason': value.reason || undefined,
      }, T(key))
    }

    // 证据对象一律由接口给：这个文件跑在宿主的 __ModuleLoader__ 里，
    // 只能 require('react')，引不到 src/lib/evidence.js，所以不在这里造证据，
    // 只按 kind / reason 选文案和颜色。
    function catalogText(catalog) {
      if (!catalog) return T('evidence.reason.unavailable')
      const key = `catalog.${catalog.status}`
      const text = T(key)
      return text === key ? T('evidence.reason.unobservable') : text
    }

    function Badge(props) {
      return h('span', { className: `dsi-badge dsi-badge--${props.kind || 'info'}` }, props.text)
    }

    function Card(props) {
      // title 为空时整个 head 不渲染，卡片就退化成纯容器；extra 放右侧动作。
      return h('section', { className: 'dsi-card' },
        props.title ? h('header', { className: 'dsi-card__head' },
          h('h3', { className: 'dsi-card__title' }, props.title),
          props.extra || null) : null,
        h('div', { className: 'dsi-card__body' }, props.children))
    }

    /** 一个数字 + 名称 + 可选解释。hint 用来放分母/口径，避免数字被误读。 */
    function Kpi(props) {
      return h('div', { className: 'dsi-kpi' },
        h('div', { className: 'dsi-kpi__value' }, fmt(props.value)),
        h('div', { className: 'dsi-kpi__label' }, props.label),
        props.hint ? h('div', { className: 'dsi-kpi__hint' }, props.hint) : null)
    }

    function Loading() {
      return h('div', { className: 'dsi-state' }, T('state.loading'))
    }

    function Empty(props) {
      return h('div', { className: 'dsi-state' },
        h('div', null, props.text || T('state.empty')),
        props.action || null)
    }

    function Failed(props) {
      return h('div', { className: 'dsi-state dsi-state--error' },
        `${T('state.error')}：${props.error && props.error.message ? props.error.message : T('state.unknownReason')}`,
        props.action || null)
    }

    /** 站内跳转。href 保留真实 hash，方便中键/新窗口打开；onClick 只是让单页
     *  跳转不触发浏览器默认行为（宿主是 SPA，不应该整页刷新）。 */
    function Link(props) {
      return h('a', {
        className: 'dsi-link',
        href: `#/${props.to}`,
        onClick: event => {
          if (event && typeof event.preventDefault === 'function') event.preventDefault()
          navigate(`/${props.to}`)
        },
      }, props.children)
    }

    /** 横条：value/max 画长度，label 放文字。max 缺省按 1 处理，避免除零。 */
    function Bar(props) {
      const value = Number.isFinite(props.value) ? props.value : 0
      const max = Number.isFinite(props.max) && props.max > 0 ? props.max : 1
      const pct = Math.max(0, Math.min(100, (value / max) * 100))
      return h('div', { className: 'dsi-bar' },
        h('div', { className: 'dsi-bar__fill', style: { width: `${pct}%` } }),
        h('span', { className: 'dsi-bar__label' }, props.label))
    }

    /**
     * 极简表格。columns = [{key, title, render?}]，render 返回 React 节点；
     * 没有 render 就对 row[key] 走 fmt（null → 不可获得）。
     */
    function Table(props) {
      return h('table', { className: 'dsi-table' },
        h('thead', null, h('tr', null, props.columns.map(column => h('th', { key: column.key }, column.title)))),
        h('tbody', null, props.rows.map((row, index) => h('tr', { key: row.key || index },
          props.columns.map(column => h('td', { key: column.key, 'data-label': column.title }, column.render ? column.render(row) : fmt(row[column.key])))))))
    }

    function List(props) {
      if (!props.items || props.items.length === 0) return props.empty || null
      return h('ul', { className: 'dsi-list' }, props.items.map((item, index) => h('li', { key: index }, item)))
    }

    // ---------- 总览 ----------
    // 对应 GET /overview。后端返回：
    //   kpis   11 个数字（会话/技能/加载/显式调用/失败/重复/目录消息/重复发布/
    //          目录字符/触发率/失败率；比率是 {numerator, denominator, value}）
    //   labels 每个比率的分子分母含义（分母不同，必须跟着数字一起显示）
    //   trend  按周 {week, sessions, loads}
    //   topSkills / untriggered / projects
    //   summary 一段模板句（不是模型写的）
    // 前端不再重算，只把 null 显示成「不可获得」。
    function OverviewView(props) {
      const state = useApi('/overview')
      if (state.loading && !state.data) return h(Loading)
      if (state.error) return h(Failed, { error: state.error, action: h('button', { className: 'dsi-btn', onClick: props.onRefresh }, T('action.reload')) })
      const data = state.data
      if (!data) return h(Empty)
      const kpis = data.kpis || {}
      const maxTrend = Math.max(1, ...(data.trend || []).map(row => row.loads))
      return h('div', { className: 'dsi-view dsi-view--overview' },
        h('p', { className: 'dsi-summary' }, data.summary || ''),
        // 第一眼只放四个能直接回答「技能到底有没有被用上」的数：
        // 有多少会话碰过技能、有多少技能真的被加载、加载了几次、目录里的名字
        // 有多大比例变成了真加载。其余数字（用户显式调用、失败、重复、目录
        // 重发、目录字符、失败率）放在下面的「更多数字」里——它们多是 0，
        // 一屏铺 11 个格子只会让真正该看的那四个被稀释掉。
        h('div', { className: 'dsi-kpis' },
          h(Kpi, { label: T('label.sessions'), value: kpis.sessionsWithSkillActivity, hint: data.labels ? data.labels.sessions : null }),
          h(Kpi, { label: T('label.skills'), value: kpis.skills }),
          h(Kpi, { label: T('label.loads'), value: kpis.loads }),
          h(Kpi, { label: T('label.triggerRate'), value: rateText(kpis.triggerRate), hint: data.labels ? data.labels.triggerRate : null })),
        h('details', { className: 'dsi-more' },
          h('summary', null, T('label.moreNumbers')),
          h('div', { className: 'dsi-kpis' },
            h(Kpi, { label: T('label.userLoads'), value: kpis.userLoads }),
            h(Kpi, { label: T('label.failures'), value: kpis.failures }),
            h(Kpi, { label: T('label.duplicates'), value: kpis.duplicates }),
            h(Kpi, { label: T('label.catalogMessages'), value: kpis.catalogMessages }),
            h(Kpi, { label: T('label.catalogChars'), value: kpis.catalogChars }),
            h(Kpi, { label: T('label.failureRate'), value: rateText(kpis.failureRate), hint: data.labels ? data.labels.failureRate : null }))),
        (data.trend && data.trend.length > 0)
          ? h(Card, { title: T('label.trend') },
            data.trend.map(row => h(Bar, { key: row.week, label: `${row.week} · ${row.sessions} ${T('label.sessions')} · ${row.loads} ${T('label.loads')}`, value: row.loads, max: maxTrend })))
          : null,
        h('div', { className: 'dsi-grid' },
          h(Card, { title: T('label.topSkills') },
            (data.topSkills && data.topSkills.length > 0)
              ? h(Table, {
                columns: [
                  { key: 'name', title: T('label.skills'), render: row => h(Link, { to: `skill/${encodeURIComponent(row.name)}` }, row.name) },
                  { key: 'loads', title: T('label.loads') },
                  { key: 'exposures', title: T('label.exposures') },
                  { key: 'sessions', title: T('label.triggeredAny') },
                  { key: 'triggerRate', title: T('label.triggerRate'), render: row => rateText(row.triggerRate) },
              { key: 'outsideCatalogLoads', title: T('catalog.outside-catalog'), render: row => fmt(row.outsideCatalogLoads) },
                ],
                rows: data.topSkills,
              })
              : h(Empty, { text: T('state.emptyFilter') })),
          h(Card, { title: T('label.untriggered') },
            (data.untriggered && data.untriggered.length > 0)
              ? h(List, {
                items: data.untriggered.map(row => h('span', null,
                  h(Link, { to: `skill/${encodeURIComponent(row.name)}` }, row.name),
                  ` · ${row.exposures} ${T('state.exposedSessions')}`)),
              })
              : h(Empty, { text: T('state.emptyFilter') }))),
        h('div', { className: 'dsi-row' },
          h(Link, { to: 'skills' }, T('action.allSkills')),
          h(Link, { to: 'sessions' }, T('action.allSessions'))))
    }

    // ---------- 技能列表 ----------
    // GET /skills?sort=…。筛选在当前页本地做（数据量是「技能数」，几十到几百），
    // 排序走后端，因为排序键（failures/triggerRate）是后端聚合出来的。
    function SkillsView() {
      const [query, setQuery] = useState('')
      const [sort, setSort] = useState('loads')
      // 默认只看「真的被加载过」的技能：88 行里只有 14 行有加载记录，
      // 其余 70 行除了名字和描述什么都没有，一屏铺开只会淹掉有用的那几行。
      const [touchedOnly, setTouchedOnly] = useState(true)
      const state = useApi(`/skills?sort=${encodeURIComponent(sort)}`, [sort])
      if (state.loading && !state.data) return h(Loading)
      if (state.error) return h(Failed, { error: state.error })
      const all = (state.data && state.data.rows) || []
      const touchedCount = all.filter(row => row.sessions > 0).length
      const rows = all.filter(row => {
        if (touchedOnly && !(row.sessions > 0)) return false
        if (!query) return true
        const needle = query.toLowerCase()
        return String(row.name).toLowerCase().includes(needle)
          || String(row.description || '').toLowerCase().includes(needle)
      })
      return h('div', { className: 'dsi-view dsi-view--skills' },
        h('div', { className: 'dsi-toolbar' },
          h('input', {
            className: 'dsi-input',
            placeholder: T('action.search'),
            value: query,
            onChange: event => setQuery(event.target.value),
          }),
          h('select', { className: 'dsi-input', value: sort, onChange: event => setSort(event.target.value) },
            h('option', { value: 'loads' }, T('label.loads')),
            h('option', { value: 'sessions' }, T('label.triggeredSessions')),
            h('option', { value: 'exposures' }, T('label.exposures')),
            h('option', { value: 'failures' }, T('label.failures')),
            h('option', { value: 'name' }, T('label.name'))),
          h('label', { className: 'dsi-muted' },
            h('input', { type: 'checkbox', checked: touchedOnly, onChange: event => setTouchedOnly(event.target.checked) }),
            ` ${T('label.touchedOnly')}（${touchedCount} / ${all.length}）`)),
        rows.length === 0
          ? h(Empty, { text: T('state.emptyFilter') })
          : h(Table, {
            columns: [
              { key: 'name', title: T('label.skills'), render: row => h(Link, { to: `skill/${encodeURIComponent(row.name)}` }, row.name) },
              {
                key: 'source',
                title: T('label.sources'),
                // 来源有两种来路：调用行里采集快照抄下的，和按路径前缀推的。
                // 推出来的必须标「推定」，否则读者会把它当成日志里的字段；
                // 一个技能在历史上可能来自多个目录，所以按集合逐个列出。
                render: row => {
                  const list = (row.sources && row.sources.length > 0) ? row.sources : (row.source ? [row.source] : [])
                  // 「没读到来源」和「没加载过」是两件事：加载过但日志里没有
                  // 目录快照，来源就是不可观察；没加载过才谈得上「未加载」。
                  if (list.length === 0) return (row.loads + row.userLoads) > 0 ? T('state.sourceUnknown') : T('state.neverLoaded')
                  return h('span', null,
                    list.join(' / '),
                    row.sourceEvidence && row.sourceEvidence.kind === 'inference'
                      ? h('span', null, ' ', h(Evidence, { value: row.sourceEvidence }))
                      : null)
                },
              },
              { key: 'exposures', title: T('label.exposures') },
              // 触发率的分母是「目录里有这个技能的会话」，分子是其中真触发过的；
              // 这一列数的是所有触发（含目录外），所以表头写明「含目录外」，
              // 否则读者会拿它当触发率的分子，得出大于 100% 的结论。
              { key: 'sessions', title: T('label.triggeredAny') },
              { key: 'loads', title: T('label.loads') },
              { key: 'failures', title: T('label.failures') },
              { key: 'duplicates', title: T('label.duplicates') },
              { key: 'triggerRate', title: T('label.triggerRate'), render: row => rateText(row.triggerRate) },
            ],
            rows,
          }))
    }

    // ---------- 单技能 ----------
    // GET /skill?name=…。row 是 manifest 里的技能行：exposures（曝光会话数）、
    // sessions（触发会话数）、loads/userLoads/failures/duplicates、chars/sessions
    // 的均值、tokensAvg（估算）、source（可能为 null → 显示「不可观察」）。
    // instances 最多 200 条（后端截断），每条的 load.ok/chars/trigger.kind 用来
    // 画状态；evidence 是 3 条摘要句 + 各自档位，回答「这个数是怎么来的」。
    function SkillView(props) {
      const name = props.route.skill
      const state = useApi(`/skill?name=${encodeURIComponent(name)}`, [name])
      if (state.loading && !state.data) return h(Loading)
      if (state.error) return h(Failed, { error: state.error })
      const data = state.data
      if (!data) return h(Empty)
      const row = data.row || {}
      return h('div', { className: 'dsi-view dsi-view--skill' },
        h('div', { className: 'dsi-head' },
          h('h2', null, row.name),
          (data.sources && data.sources.length > 0) ? h('span', { className: 'dsi-muted' }, data.sources.join(' / ')) : null),
        row.description ? h('p', { className: 'dsi-muted' }, row.description) : null,
        h('p', { className: 'dsi-summary' }, data.summary || ''),
        h('div', { className: 'dsi-kpis' },
          h(Kpi, { label: T('label.exposures'), value: row.exposures }),
          h(Kpi, { label: T('label.triggeredInCatalog'), value: row.inCatalogTriggeredSessions, hint: T('hint.triggeredInCatalog') }),
          h(Kpi, { label: T('label.triggeredAny'), value: row.sessions }),
          h(Kpi, { label: T('label.loads'), value: row.loads }),
          h(Kpi, { label: T('label.failures'), value: row.failures }),
          h(Kpi, { label: T('label.triggerRate'), value: rateText(row.triggerRate) }),
          h(Kpi, { label: T('label.charsAvg'), value: fmt(row.charsAvg) }),
          h(Kpi, { label: T('label.tokensAvg'), value: fmt(row.tokensAvg) }),
          h(Kpi, { label: T('label.sources'), value: (data.sources && data.sources.length > 0) ? data.sources.join(' / ') : fmt(row.source, T('catalog.unobservable')) })),
        h(Card, { title: T('label.instances') },
          (data.instances && data.instances.length > 0)
            ? h(Table, {
              columns: [
                { key: 'sessionTitle', title: T('label.session'), render: item => h(Link, { to: `instance/${encodeURIComponent(item.session)}/${encodeURIComponent(item.id)}` }, item.sessionTitle || item.session) },
                { key: 'id', title: T('label.instance') },
                { key: 'kind', title: T('label.trigger'), render: item => (item.trigger && item.trigger.kind === 'user' ? T('badge.user') : T('badge.model')) },
                { key: 'chars', title: T('label.chars'), render: item => fmt(item.load && item.load.chars) },
                { key: 'ok', title: T('label.result'), render: item => (item.load && item.load.ok === false ? h(Badge, { kind: 'error', text: T('badge.failure') }) : (item.load && item.load.ok === true ? T('badge.ok') : T('badge.incomplete'))) },
                { key: 'catalog', title: T('label.catalogStatus'), render: item => (item.catalog ? catalogText(item.catalog) : T('evidence.reason.unavailable')) },
              ],
              rows: data.instances,
            })
            : h(Empty, { text: T('state.emptyFilter') })),
        h('div', { className: 'dsi-grid' },
          h(Card, { title: T('label.coParticipants') },
            h(List, { items: (data.coParticipants || []).map(item => `${item.name} · ${item.sessions} ${T('label.sessions')}`) })),
          h(Card, { title: T('label.trend') },
            h(List, { items: (data.trend || []).map(item => `${item.week} · ${item.loads} ${T('label.loads')} · ${item.failures} ${T('label.failures')}`) }))),
        h(Card, { title: T('label.tier') },
          h(List, { items: (data.evidence || []).map(item => h('span', null, h(Evidence, { value: item.evidence }), ` ${item.text}`)) })),
        h(Link, { to: 'skills' }, `← ${T('action.back')}`))
    }

    // ---------- 会话列表 ----------
    // GET /sessions。row 里 title 是会话标题（可能由会话内首条需求兜底），
    // catalogMessages 是目录事件数（收到过几次目录），catalogRevisions 是
    // 内容真正变过几次（相邻哈希不同）；两者不再合成一个 versions。
    // capture 是采集覆盖区间；origin 为 subagent 时打标。
    function SessionsView() {
      const [query, setQuery] = useState('')
      // 默认只看「和技能有关」的会话：243 个会话里只有 23 个加载过技能，
      // 其余整行的技能列都是空的——那不是「没加载」，是「这次会话没碰技能」。
      const [withSkillsOnly, setWithSkillsOnly] = useState(true)
      const state = useApi('/sessions')
      if (state.loading && !state.data) return h(Loading)
      if (state.error) return h(Failed, { error: state.error })
      const all = (state.data && state.data.rows) || []
      const withSkillsCount = all.filter(row => (row.loads || 0) + (row.userLoads || 0) > 0).length
      const rows = all.filter(row => {
        if (withSkillsOnly && (row.loads || 0) + (row.userLoads || 0) === 0) return false
        if (!query) return true
        const needle = query.toLowerCase()
        return String(row.title || '').toLowerCase().includes(needle)
          || String(row.project || '').toLowerCase().includes(needle)
          || String(row.id).toLowerCase().includes(needle)
      })
      return h('div', { className: 'dsi-view dsi-view--sessions' },
        h('div', { className: 'dsi-toolbar' },
          h('input', {
            className: 'dsi-input',
            placeholder: T('state.searchPlaceholder'),
            value: query,
            onChange: event => setQuery(event.target.value),
          }),
          h('label', { className: 'dsi-muted' },
            h('input', { type: 'checkbox', checked: withSkillsOnly, onChange: event => setWithSkillsOnly(event.target.checked) }),
            ` ${T('label.touchedSkillsOnly')}（${withSkillsCount} / ${all.length}）`)),
        rows.length === 0
          ? h(Empty, { text: T('state.emptyFilter') })
          : h(Table, {
            columns: [
              { key: 'title', title: T('label.session'), render: row => h(Link, { to: `session/${encodeURIComponent(row.id)}` }, row.title || row.id) },
              { key: 'project', title: T('label.project') },
              { key: 'turns', title: T('label.turns') },
              { key: 'loads', title: T('label.loads') },
              { key: 'failures', title: T('label.failures') },
              { key: 'messages', title: T('label.catalogMessages'), render: row => fmt(row.catalogMessages) },
              { key: 'revisions', title: T('label.catalogRevisions'), render: row => fmt(row.catalogRevisions) },
              {
                key: 'capture',
                title: T('label.capture'),
                // 采集覆盖是「从第几条事件开始记」的区间，不是布尔值：
                // 中途开始采集的会话，早期实例仍属于「当时未采集」。
                render: row => h(Evidence, { value: row.captureEvidence }),
              },
              { key: 'origin', title: T('label.sources'), render: row => (row.origin === 'subagent' ? h(Badge, { kind: 'info', text: T('badge.subagent') }) : T('badge.mainSession')) },
            ],
            rows,
          }))
    }

    // ---------- 单会话 ----------
    // GET /session?id=…。record 是落盘的会话记录（sessions/<id>.json 的瘦身版）：
    //   counts{turns,catalogs,loads,userLoads,completed,failures} 是直接计数；
    //   instances 每次使用一条；timeline 是目录/调用/结果/压缩/产物的合并序列；
    //   blanks 是「连续多轮没有技能活动」的区间，只给轮次和 seq。
    // sentences.session 是模板句，不是模型生成。
    function SessionView(props) {
      const id = props.route.session
      const state = useApi(`/session?id=${encodeURIComponent(id)}`, [id])
      if (state.loading && !state.data) return h(Loading)
      if (state.error) return h(Failed, { error: state.error })
      const data = state.data
      if (!data) return h(Empty)
      const record = data.record || {}
      const summary = data.summary || {}
      return h('div', { className: 'dsi-view dsi-view--session' },
        h('div', { className: 'dsi-head' },
          h('h2', null, summary.title || record.session?.title || id),
          record.origin === 'subagent' ? h(Badge, { kind: 'info', text: T('badge.subagent') }) : null),
        h('p', { className: 'dsi-muted' }, `${record.session?.cwd || T('state.unnamedProject')} · ${fmtTime(record.session?.createdAt)}`),
        data.notice ? h('p', { className: 'dsi-notice' }, data.notice) : null,
        h('p', { className: 'dsi-summary' }, data.sentences?.session || ''),
        h('div', { className: 'dsi-kpis' },
          h(Kpi, { label: T('label.turns'), value: record.counts?.turns }),
          h(Kpi, { label: T('label.loads'), value: record.counts?.loads }),
          h(Kpi, { label: T('label.userLoads'), value: record.counts?.userLoads }),
          h(Kpi, { label: T('label.failures'), value: record.counts?.failures }),
          h(Kpi, { label: T('label.catalogMessages'), value: record.counts?.catalogMessages }),
          h(Kpi, { label: T('label.duplicates'), value: (record.instances || []).filter(item => item && item.repeat === true).length })),
        h(Card, { title: T('label.instances') },
          (record.instances && record.instances.length > 0)
            ? h('ul', { className: 'dsi-list' }, record.instances.map(instance => h('li', { key: instance.id },
              h(Link, { to: `instance/${encodeURIComponent(id)}/${encodeURIComponent(instance.id)}` }, `${instance.skill} · ${instance.id}`),
              ' ',
              // 目录状态是「调用发生时这个名字在不在目录里」，和「有没有被加载」
              // 是两件事：目录外的调用一样可能成功。
              instance.catalog ? h('span', { className: 'dsi-muted' }, `${T('label.catalogStatus')}：${catalogText(instance.catalog)}`) : null,
              instance.catalog ? h(Evidence, { value: instance.catalogEvidence }) : null,
              (instance.notes || []).map((note, index) => h(Badge, { key: index, kind: 'warn', text: note })),
              instance.load?.ok === false ? h(Badge, { kind: 'error', text: T('badge.failure') }) : null,
              instance.repeat ? h(Badge, { kind: 'warn', text: T('badge.duplicate') }) : null)))
            : h(Empty, { text: T('state.emptyFilter') })),
        h(Card, { title: T('label.timeline') },
          h('ol', { className: 'dsi-timeline' }, (record.timeline || []).slice(-200).map(entry => h('li', { key: entry.seq },
            h('span', { className: 'dsi-timeline__seq' }, `#${fmt(entry.seq)}`),
            h('span', { className: 'dsi-timeline__type' }, entry.type),
            h('span', { className: 'dsi-timeline__label' }, entry.label || ''))))),
        (record.blanks && record.blanks.length > 0)
          ? h(Card, { title: T('label.blanks') }, h(List, { items: record.blanks.map(blank => `${T('label.turnsUnit')} ${fmt(blank.fromTurn)}–${fmt(blank.toTurn)} · #${fmt(blank.fromSeq)} → #${fmt(blank.toSeq)}`) }))
          : null,
        h('div', { className: 'dsi-row' },
          h('button', { className: 'dsi-btn', onClick: () => props.onOpenSession(id) }, T('action.openSession')),
          h('a', { className: 'dsi-btn', href: `${API}/export?session=${encodeURIComponent(id)}`, download: 'dsh-skill-review-session.json' }, T('action.export'))),
        h(Link, { to: 'sessions' }, `← ${T('action.back')}`))
    }

    // ---------- 单实例 ----------
    // GET /instance?session=&id=…。sections 固定五段（触发 / 加载 / 当时 /
    // 后续 / 证据链）。
    //
    // 证据档位是**逐行**的，不是每段一个：同一段里「结果事件 #12」是直接记录，
    // 而「来源 user-dsh」是从路径前缀推的，只能算推定。段标题右侧那个档位是
    // 这一段的总体说明，真正的判据在每一行右边。
    //
    // `data.notice` 非空时（历史会话，没有旁路采集文件）页面顶部要挂一条说明：
    // 有些格子不是「没有」，是「当时没人记」。
    function InstanceView(props) {
      const sessionId = props.route.session
      const instanceId = props.route.instance
      const state = useApi(`/instance?session=${encodeURIComponent(sessionId)}&id=${encodeURIComponent(instanceId)}`, [sessionId, instanceId])
      if (state.loading && !state.data) return h(Loading)
      if (state.error) return h(Failed, { error: state.error })
      const data = state.data
      if (!data) return h(Empty)
      return h('div', { className: 'dsi-view dsi-view--instance' },
        h('h2', null, `${data.instance?.skill} · ${instanceId}`),
        h('p', { className: 'dsi-muted' }, data.session?.title || sessionId),
        data.notice ? h('p', { className: 'dsi-notice' }, data.notice) : null,
        h(List, { items: data.sentences || [] }),
        (data.sections || []).map(section => h(Card, {
          key: section.key,
          title: section.title,
          extra: h(Evidence, { value: section.evidence }),
        }, h(Table, {
          columns: [
            { key: 'key', title: T('label.item') },
            { key: 'value', title: T('label.value'), render: row => fmt(row.value) },
            { key: 'evidence', title: T('label.tier'), render: row => h(Evidence, { value: row.evidence }) },
          ],
          rows: section.rows || [],
        }))),
        (data.evidence || []).length > 0
          ? h(Card, { title: T('label.howNumbers') },
            h(List, { items: (data.evidence || []).map(item => h('span', null, h(Evidence, { value: item.evidence }), ` ${item.text}`)) }))
          : null,
        h('div', { className: 'dsi-row' },
          h('button', { className: 'dsi-btn', onClick: () => props.onOpenSession(sessionId) }, T('action.openSession')),
          h(Link, { to: `session/${encodeURIComponent(sessionId)}` }, `← ${T('action.back')}`)))
    }

    // ---------- 设置抽屉 ----------
    // 只读展示 /status 里的配置快照：capture（旁路采集开关 + 已写行数）、
    // ai（开关 + 是否接通模型，恒为未接通）、index（状态 + 已索引会话数）。
    // 改配置不在页面里做——配置属于插件条目，改完要重启宿主，页面里做会
    // 产生「看起来保存了、其实没生效」的假象。
    function Settings(props) {
      const status = props.status || {}
      const capture = status.capture || {}
      const index = status.index || {}
      return h('div', { className: 'dsi-settings' },
        h('div', { className: 'dsi-settings__row' },
          h('span', null, T('settings.capture')),
          h('span', null, capture.enabled ? T('settings.on') : T('settings.off')),
          h('span', { className: 'dsi-muted' }, `${T('state.captureWritten')} ${fmt(capture.lines)} ${T('label.lines')} / ${fmt(capture.sessions)} ${T('label.sessions')}`)),
        h('div', { className: 'dsi-settings__row' },
          h('span', null, T('label.indexState')),
          h('span', null, index.state || T('evidence.reason.unavailable')),
          h('span', { className: 'dsi-muted' }, `${T('state.indexed')} ${fmt(index.indexed)} ${T('label.sessions')}`)),
        h('p', { className: 'dsi-muted' }, T('settings.note')))
    }

    // ---------- 主视图 ----------
    // 外壳负责四件事：
    // 1. 监听 hashchange，把当前路由传给对应视图；
    // 2. 每次切路由刷新 /status（索引是否就绪、采集开关）；
    // 3. 「刷新索引」= POST /refresh 拿 jobId，然后每 2 秒查一次 /job，
    //    直到 state 不是 running（进度条显示 done/total）；
    // 4. 「在原会话中打开」：优先用宿主的 uiWorkspace.openSession，
    //    没有这个服务时退到全局钩子；两者都没有就静默不动作。
    function MainView() {
      const route = useRoute()
      const [status, setStatus] = useState(null)
      const [job, setJob] = useState(null)
      const [showSettings, setShowSettings] = useState(false)

      const loadStatus = useCallback(() => {
        api('/status').then(setStatus).catch(() => setStatus(null))
      }, [])

      useEffect(() => { loadStatus() }, [loadStatus, route.name])

      useEffect(() => {
        // 轮询而不是 SSE：刷新是一个「最多几秒」的短作业，2 秒一问足够，
        // 也省掉一条长连接的生命周期管理；job 结束后再拉一次 status。
        if (!job || job.state !== 'running') return undefined
        const timer = setTimeout(() => {
          api(`/job?id=${encodeURIComponent(job.jobId)}`).then(next => {
            setJob(next)
            if (next.state !== 'running') {
              loadStatus()
              navigate(globalThis.location ? globalThis.location.hash || '/overview' : '/overview')
            }
          }).catch(() => setJob(null))
        }, 2000)
        return () => clearTimeout(timer)
      }, [job, loadStatus])

      const openSession = useCallback(id => {
        const workspace = WORKSPACE
        if (workspace && typeof workspace.openSession === 'function') {
          workspace.openSession(id)
          return
        }
        if (globalThis.dshSkillInsightOpenSession) globalThis.dshSkillInsightOpenSession(id)
      }, [])

      const refresh = useCallback(() => {
        api('/refresh', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ mode: 'incremental' }),
        }).then(result => setJob({ jobId: result.jobId, state: result.state || 'running' }))
          .catch(error => setStatus(previous => ({ ...(previous || {}), refreshError: error.message })))
      }, [])

      const current = route.name
      return h('div', { className: 'dsi-root' },
        h('header', { className: 'dsi-header' },
          h('div', null,
            h('h1', { className: 'dsi-header__title' }, T('app.title')),
            h('p', { className: 'dsi-header__sub' }, T('app.subtitle'))),
          h('div', { className: 'dsi-header__actions' },
            h('button', { className: 'dsi-btn', onClick: refresh, disabled: Boolean(job && job.state === 'running') },
              job && job.state === 'running' ? `${T('state.indexing')} ${fmt(job.done)}/${fmt(job.total)}` : T('action.refresh')),
            h('button', { className: 'dsi-btn', onClick: () => setShowSettings(value => !value) }, T('action.settings')))),
        h('nav', { className: 'dsi-nav' },
          ['overview', 'skills', 'sessions'].map(key => h('a', {
            key,
            className: `dsi-nav__item${current === key || (key === 'skills' && current === 'skill') || (key === 'sessions' && current === 'session') || (key === 'sessions' && current === 'instance') ? ' dsi-nav__item--active' : ''}`,
            href: `#/${key}`,
            onClick: event => { if (event && event.preventDefault) event.preventDefault(); navigate(`/${key}`) },
          }, key === 'overview' ? T('nav.overview') : key === 'skills' ? T('nav.skills') : T('nav.sessions')))),
        showSettings ? h(Settings, { status }) : null,
        job && job.state === 'running' ? h('div', { className: 'dsi-progress' }, `${T('state.indexing')} ${fmt(job.done)}/${fmt(job.total)}`) : null,
        h('main', { className: 'dsi-main' },
          current === 'overview' ? h(OverviewView, { onRefresh: refresh }) : null,
          current === 'skills' ? h(SkillsView) : null,
          current === 'skill' ? h(SkillView, { route }) : null,
          current === 'sessions' ? h(SessionsView) : null,
          current === 'session' ? h(SessionView, { route, onOpenSession: openSession }) : null,
          current === 'instance' ? h(InstanceView, { route, onOpenSession: openSession }) : null))
    }

    /** 侧栏图标：四面递增的竖条，示意「统计/层级」。颜色继承 currentColor，
     *  所以选中态由宿主配色自动带出来。size 由槽位传入（默认 18）。 */
    function SidebarIcon(props) {
      const size = props && Number.isFinite(props.size) ? props.size : 18
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
        h('path', { d: 'M4 19V5', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round' }),
        h('path', { d: 'M9 19V11', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round' }),
        h('path', { d: 'M14 19V8', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round' }),
        h('path', { d: 'M19 19v-5', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round' }))
    }

    /**
     * 全部样式都在这一段字符串里。约束：
     * • 只用 `--dsw-alias-*` 主题变量，浅色/深色由宿主切换，本文件不写死颜色；
     * • 类名统一 `dsi-` 前缀，避免和宿主或其他插件撞车；
     * • 不引外部字体/图标，侧栏图标用内联 SVG。
     */
    const CSS = `
/* ==========================================================================
   方案八「便签编年史」· 纯 CSS 呈现层
   五种材质：墙 / 纸片 / 便签 / 卷宗 / 屏幕。三类字体：楷体标题、无衬线正文、等宽数字。
   十条规则：颜色、字体、圆角、装饰、阴影、版式、层级、动效、状态色、局部变量。
   不改 DOM、不改类名、不改文案；所有色值集中在 dsi-palette 块内。
   ========================================================================== */

/* ---------- 1. 调色板与局部变量 ---------- */
.dsi-root {
  /* dsi-palette:start */
  --dsi-wall: #DCD2BF;
  --dsi-wall-2: #D2C5AD;
  --dsi-wall-tex:
    radial-gradient(circle at 18% 22%, rgba(255,255,255,.18), transparent 55%),
    radial-gradient(rgba(92,70,38,.075) 1px, transparent 1.2px),
    repeating-linear-gradient(0deg, rgba(92,70,38,.026) 0 1px, transparent 1px 3px),
    repeating-linear-gradient(90deg, rgba(92,70,38,.02) 0 1px, transparent 1px 4px);
  --dsi-paper: #FFFCF3;
  --dsi-paper-2: #FBF3E2;
  --dsi-paper-3: #F5EAD5;
  --dsi-ink: #2B2620;
  --dsi-ink-2: #6B6051;
  --dsi-ink-3: #988A74;
  --dsi-wall-ink: #2B2620;
  --dsi-wall-ink-2: #5B5142;
  --dsi-line: #E3D7C0;
  --dsi-line-2: #D2C1A2;
  --dsi-pin: #C4483C;
  --dsi-pin-hi: #EC7768;
  --dsi-pin-lo: #9C2E26;
  --dsi-pin-shadow: 0 1px 2px rgba(70,20,16,.35);
  --dsi-tape: rgba(255,250,235,.62);
  --dsi-tape-edge: rgba(120,98,60,.28);
  --dsi-note-1: #FBE6A2;
  --dsi-note-2: #CFE6D2;
  --dsi-note-3: #F7C9B7;
  --dsi-note-4: #C9DDEC;
  --dsi-note-5: #DFD2EE;
  --dsi-screen: #24262B;
  --dsi-screen-2: #2B2E34;
  --dsi-screen-grad: linear-gradient(180deg, #292C32, #22252A);
  --dsi-screen-line: #3B3E45;
  --dsi-screen-text: #F2EFE7;
  --dsi-screen-muted: #A5A8AE;
  --dsi-screen-muted-2: #898D94;
  --dsi-screen-edge: #14161A;
  --dsi-screen-shadow:
    0 20px 38px rgba(40,28,12,.38),
    0 2px 4px rgba(40,28,12,.28),
    inset 0 1px 0 rgba(255,255,255,.08);
  --dsi-blue: #5B8DEF;
  --dsi-amber: #E3A33B;
  --dsi-teal: #4FB3A6;
  --dsi-rust: #C9705E;
  --dsi-violet: #8D7BC4;
  --dsi-olive: #7A9A62;
  --dsi-clay: #D18B6A;
  --dsi-slate: #6F8FA8;
  --dsi-rule-red: rgba(196,72,60,.18);
  --dsi-spine: #B08A5A;
  --dsi-rust-ink: #7A2F24;
  --dsi-amber-ink: #8A5D18;
  --dsi-violet-ink: #5B4A86;
  --dsi-shadow-paper: 0 9px 18px rgba(82,60,30,.11), 0 1px 2px rgba(82,60,30,.13);
  --dsi-shadow-paper-hover: 0 13px 24px rgba(82,60,30,.15), 0 2px 3px rgba(82,60,30,.15);
  --dsi-shadow-note: 0 7px 14px rgba(82,60,30,.14);
  --dsi-shadow-note-hover: 0 12px 20px rgba(82,60,30,.18);
  --dsi-shadow-control: 0 2px 4px rgba(82,60,30,.12);
  --dsi-radius-paper: 2px;
  --dsi-radius-screen: 10px;
  --dsi-gap: 20px;
  --dsi-maxw: 1480px;
  --dsi-font-title: "Kaiti SC", "KaiTi", "STKaiti", "Noto Serif SC", "Songti SC", serif;
  --dsi-font-body: "Inter", "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif;
  --dsi-font-mono: "JetBrains Mono", Consolas, "Courier New", monospace;
  /* dsi-palette:end */

  position: relative;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 100%;
  height: 100%;
  overflow: auto;
  padding: 22px 26px 70px;
  background-color: var(--dsi-wall);
  background-image: var(--dsi-wall-tex);
  background-size: auto, 4px 4px, auto, auto;
  color: var(--dsi-ink);
  font-family: var(--dsi-font-body);
  font-size: 13px;
  line-height: 1.55;
  container-type: inline-size;
  container-name: dsi;
}

/* 深色主题：只换变量值，不换结构。墙更深、纸略旧，便签保持低饱和原色。 */
body[data-ds-dark-theme] .dsi-root {
  /* dsi-palette:start */
  --dsi-wall: #2F2B25;
  --dsi-wall-2: #27241F;
  --dsi-wall-tex:
    radial-gradient(circle at 18% 22%, rgba(255,236,200,.06), transparent 55%),
    radial-gradient(rgba(255,240,210,.05) 1px, transparent 1.2px),
    repeating-linear-gradient(0deg, rgba(0,0,0,.10) 0 1px, transparent 1px 3px);
  --dsi-paper: #EFE7D6;
  --dsi-paper-2: #E7DDC8;
  --dsi-paper-3: #DDD1B8;
  --dsi-ink: #241F18;
  --dsi-ink-2: #4C4438;
  --dsi-ink-3: #786C59;
  --dsi-wall-ink: #F2EFE7;
  --dsi-wall-ink-2: #D8CCB6;
  --dsi-line: #C9BA9E;
  --dsi-line-2: #B4A385;
  --dsi-tape: rgba(255,250,240,.5);
  --dsi-tape-edge: rgba(80,64,40,.30);
  --dsi-shadow-paper: 0 9px 18px rgba(0,0,0,.35), 0 1px 2px rgba(0,0,0,.30);
  --dsi-shadow-paper-hover: 0 13px 24px rgba(0,0,0,.42), 0 2px 3px rgba(0,0,0,.32);
  --dsi-shadow-note: 0 7px 14px rgba(0,0,0,.40);
  --dsi-shadow-note-hover: 0 12px 20px rgba(0,0,0,.48);
  --dsi-shadow-control: 0 2px 4px rgba(0,0,0,.35);
  /* dsi-palette:end */
}

:where(.dsi-root, .dsi-root *) { box-sizing: border-box; }

/* ---------- 2. 外壳：木框标牌 + 文件页签 ---------- */
.dsi-header {
  position: sticky;
  top: -22px;
  z-index: 20;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin: -22px -26px 0;
  padding: 22px 26px 12px;
  background: linear-gradient(180deg, var(--dsi-wall) 0%, var(--dsi-wall) 78%, transparent 100%);
}
.dsi-header__title {
  margin: 0;
  font-family: var(--dsi-font-title);
  font-size: 23px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: .02em;
  color: var(--dsi-wall-ink);
}
.dsi-header__sub {
  margin: 4px 0 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--dsi-wall-ink-2);
}
.dsi-header__actions { display: flex; flex-wrap: wrap; gap: 8px; }

.dsi-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-bottom: 2px;
}
.dsi-nav__item {
  padding: 6px 14px;
  border: 1px solid var(--dsi-line);
  border-radius: var(--dsi-radius-paper) var(--dsi-radius-paper) 0 0;
  background: var(--dsi-paper-2);
  color: var(--dsi-ink-2);
  font-size: 12px;
  text-decoration: none;
  transition: background .16s ease-out, color .16s ease-out;
}
.dsi-nav__item:hover { background: var(--dsi-paper-3); color: var(--dsi-ink-2); }
.dsi-nav__item--active {
  background: var(--dsi-paper);
  color: var(--dsi-ink);
  border-color: var(--dsi-line-2);
  box-shadow: inset 0 2px 0 var(--dsi-pin);
}

.dsi-main { display: flex; flex-direction: column; gap: var(--dsi-gap); width: 100%; }

/* ---------- 3. 页面栅格：12 列，宽屏并排，窄屏单列 ---------- */
.dsi-view {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: var(--dsi-gap);
  align-items: start;
  width: 100%;
  max-width: var(--dsi-maxw);
  margin: 0 auto;
}
.dsi-view > * { grid-column: 1 / -1; min-width: 0; }
.dsi-view > .dsi-muted { color: var(--dsi-wall-ink-2); }
.dsi-view > h2 { color: var(--dsi-wall-ink); }
.dsi-view > .dsi-link { color: var(--dsi-wall-ink-2); }

/* ---------- 4. 纸片：内容容器，胶带只在顶部中心 ---------- */
.dsi-card {
  position: relative;
  background: var(--dsi-paper);
  border: 1px solid var(--dsi-line);
  border-radius: var(--dsi-radius-paper);
  box-shadow: var(--dsi-shadow-paper);
  transition: box-shadow .16s ease-out;
}
.dsi-card:hover { box-shadow: var(--dsi-shadow-paper-hover); }
.dsi-card::before {
  content: "";
  position: absolute;
  top: -8px;
  left: 50%;
  width: 62px;
  height: 16px;
  margin-left: -31px;
  background: var(--dsi-tape);
  border-left: 1px dashed var(--dsi-tape-edge);
  border-right: 1px dashed var(--dsi-tape-edge);
  transform: rotate(-2.2deg);
  pointer-events: none;
}
.dsi-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 41px;
  padding: 0 15px;
  border-bottom: 1px dashed var(--dsi-line-2);
}
.dsi-card__title {
  margin: 0;
  font-family: var(--dsi-font-title);
  font-size: 15.5px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: .02em;
  color: var(--dsi-ink);
}
.dsi-card__body { padding: 14px 15px; }

/* ---------- 5. 便签：数字与短摘要，图钉 + 五色 + 微旋 ---------- */
.dsi-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}
.dsi-kpi {
  position: relative;
  padding: 13px 14px 11px;
  background: var(--dsi-note-1);
  border: 1px solid var(--dsi-line);
  border-radius: var(--dsi-radius-paper);
  box-shadow: var(--dsi-shadow-note);
  transform: rotate(-0.7deg);
  transition: transform .16s ease-out, box-shadow .16s ease-out;
}
.dsi-kpi:nth-child(5n+1) { background: var(--dsi-note-1); }
.dsi-kpi:nth-child(5n+2) { background: var(--dsi-note-2); }
.dsi-kpi:nth-child(5n+3) { background: var(--dsi-note-3); }
.dsi-kpi:nth-child(5n+4) { background: var(--dsi-note-4); }
.dsi-kpi:nth-child(5n+5) { background: var(--dsi-note-5); }
.dsi-kpi:nth-child(6n+1) { transform: rotate(-0.7deg); }
.dsi-kpi:nth-child(6n+2) { transform: rotate(0.6deg); }
.dsi-kpi:nth-child(6n+3) { transform: rotate(-0.4deg); }
.dsi-kpi:nth-child(6n+4) { transform: rotate(0.8deg); }
.dsi-kpi:nth-child(6n+5) { transform: rotate(-0.6deg); }
.dsi-kpi:nth-child(6n)   { transform: rotate(0.5deg); }
.dsi-kpi::before {
  content: "";
  position: absolute;
  top: -5px;
  left: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, var(--dsi-pin-hi), var(--dsi-pin-lo));
  box-shadow: var(--dsi-pin-shadow);
  pointer-events: none;
}
.dsi-kpi:hover { transform: rotate(0deg) translateY(-3px); box-shadow: var(--dsi-shadow-note-hover); }
.dsi-kpi__value {
  font-family: var(--dsi-font-mono);
  font-size: 27px;
  font-weight: 600;
  line-height: 1.05;
  letter-spacing: -.01em;
  color: var(--dsi-ink);
}
.dsi-kpi__label {
  margin-top: 6px;
  font-size: 9px;
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: .12em;
  color: var(--dsi-ink-2);
}
.dsi-kpi__hint {
  margin-top: 4px;
  font-size: 10.5px;
  line-height: 1.45;
  color: var(--dsi-ink-3);
}

/* 总览顶部唯一深色数据看板：真实只有 4 个主数字，就按 4 列落。 */
.dsi-view--overview > .dsi-kpis {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0;
  padding: 16px 20px 13px;
  background: var(--dsi-screen-grad);
  border: 1px solid var(--dsi-screen-edge);
  border-radius: var(--dsi-radius-screen);
  box-shadow: var(--dsi-screen-shadow);
}
.dsi-view--overview > .dsi-kpis .dsi-kpi {
  padding: 10px 14px 9px;
  background: transparent;
  border: 0;
  border-top: 1px solid var(--dsi-screen-line);
  border-bottom: 1px solid var(--dsi-screen-line);
  border-right: 1px solid var(--dsi-screen-line);
  border-radius: 0;
  box-shadow: none;
  transform: none;
}
.dsi-view--overview > .dsi-kpis .dsi-kpi:last-child { border-right: 0; }
.dsi-view--overview > .dsi-kpis .dsi-kpi::before { display: none; }
.dsi-view--overview > .dsi-kpis .dsi-kpi:hover { transform: none; box-shadow: none; }
.dsi-view--overview > .dsi-kpis .dsi-kpi__value {
  font-size: 30px;
  color: var(--dsi-screen-text);
}
.dsi-view--overview > .dsi-kpis .dsi-kpi__label { color: var(--dsi-screen-muted); }
.dsi-view--overview > .dsi-kpis .dsi-kpi__hint { color: var(--dsi-screen-muted-2); }

/* “更多数字”与“推定分类”两处抽屉：票据夹式小纸片。 */
.dsi-more {
  padding: 8px 12px;
  background: var(--dsi-paper-2);
  border: 1px dashed var(--dsi-line-2);
  border-radius: var(--dsi-radius-paper);
}
.dsi-more > summary {
  cursor: pointer;
  list-style: none;
  font-size: 11.5px;
  letter-spacing: .02em;
  color: var(--dsi-ink-2);
}
.dsi-more > summary::-webkit-details-marker { display: none; }
.dsi-more > summary::before {
  content: "▸";
  display: inline-block;
  margin-right: 6px;
  color: var(--dsi-pin);
  transition: transform .16s ease-out;
}
.dsi-more[open] > summary::before { transform: rotate(90deg); }
.dsi-more[open] > summary {
  margin-bottom: 10px;
  padding-bottom: 6px;
  border-bottom: 1px dotted var(--dsi-line-2);
}
.dsi-more .dsi-kpis {
  grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
  gap: 14px;
  margin-top: 10px;
}
.dsi-more .dsi-kpi { padding: 10px 11px 9px; }
.dsi-more .dsi-kpi__value { font-size: 20px; }
.dsi-more .dsi-kpi__label { font-size: 8.5px; }

/* 摘要条：墙上的摘要纸条。 */
.dsi-summary {
  margin: 0;
  padding: 12px 16px;
  background: var(--dsi-paper-2);
  border: 1px solid var(--dsi-line);
  border-left: 3px solid var(--dsi-pin);
  border-radius: var(--dsi-radius-paper);
  box-shadow: var(--dsi-shadow-paper);
  color: var(--dsi-ink-2);
  font-size: 13.5px;
  line-height: 1.6;
  transform: rotate(-0.15deg);
}

/* ---------- 6. 总览专用分栏 ---------- */
.dsi-view--overview > .dsi-card { grid-column: 1 / -1; }
.dsi-view--overview > .dsi-grid {
  grid-column: 1 / -1;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

/* ---------- 7. 纸面账本：技能列表与会话内清单 ---------- */
.dsi-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
  color: var(--dsi-ink-2);
}
.dsi-table th {
  padding: 6px 8px 7px;
  border-bottom: 1px solid var(--dsi-line-2);
  text-align: left;
  font-size: 9px;
  font-weight: 600;
  letter-spacing: .12em;
  color: var(--dsi-ink-3);
  white-space: nowrap;
}
.dsi-table td {
  padding: 9px 8px;
  border-bottom: 1px dotted var(--dsi-line-2);
  vertical-align: top;
}
.dsi-table tbody tr { transition: background .15s ease-out; }
.dsi-card .dsi-table tbody tr:hover td { background: var(--dsi-paper-2); }
.dsi-table th:first-child,
.dsi-table td:first-child { padding-left: 12px; }

/* 技能列表：整张表就是一张账本纸，左侧红页边线。 */
.dsi-view--skills > .dsi-table {
  background: var(--dsi-paper);
  border: 1px solid var(--dsi-line);
  box-shadow: var(--dsi-shadow-paper);
}
.dsi-view--skills > .dsi-table tbody tr {
  background-image: linear-gradient(90deg, transparent 0 33px, var(--dsi-rule-red) 33px 34px, transparent 34px);
}
/* 红页边线落在 34px，首列文字让到 44px，避免压字。 */
.dsi-view--skills > .dsi-table th:first-child,
.dsi-view--skills > .dsi-table td:first-child { padding-left: 44px; }

/* ---------- 8. 表单工具条：检索纸条 ---------- */
.dsi-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: var(--dsi-paper-2);
  border: 1px dashed var(--dsi-line-2);
  border-radius: var(--dsi-radius-paper);
}
.dsi-input {
  flex: 1;
  min-width: 180px;
  padding: 5px 8px;
  background: var(--dsi-paper);
  border: 1px solid var(--dsi-line-2);
  border-bottom-width: 2px;
  border-radius: var(--dsi-radius-paper);
  color: var(--dsi-ink);
  font-family: var(--dsi-font-body);
  font-size: 12.5px;
  line-height: 1.4;
  outline: none;
  transition: border-color .16s ease-out, box-shadow .16s ease-out;
}
select.dsi-input { flex: 0 0 auto; min-width: 110px; }
.dsi-input:focus {
  border-color: var(--dsi-pin);
  box-shadow: 0 0 0 2px var(--dsi-rule-red);
}
.dsi-toolbar > .dsi-muted {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  background: var(--dsi-note-4);
  border: 1px solid var(--dsi-line);
  border-radius: var(--dsi-radius-paper);
  box-shadow: var(--dsi-shadow-note);
  font-size: 11px;
  color: var(--dsi-ink-2);
  transform: rotate(-0.5deg);
}
.dsi-toolbar input[type="checkbox"] {
  width: 13px;
  height: 13px;
  accent-color: var(--dsi-pin);
}

/* ---------- 9. 条形：单序列横向，替代原型双柱 ---------- */
.dsi-bar {
  position: relative;
  height: 22px;
  margin: 0;
  background: transparent;
  border-bottom: 1px dotted var(--dsi-line-2);
  border-radius: 0;
  overflow: visible;
}
.dsi-bar:first-child { border-top: 1px dotted var(--dsi-line-2); }
.dsi-bar__fill {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 0;
  background: color-mix(in srgb, var(--dsi-blue) 40%, transparent);
  border-left: 2px solid var(--dsi-blue);
  border-radius: 0;
  transition: background .16s ease-out;
}
.dsi-bar:hover .dsi-bar__fill { background: color-mix(in srgb, var(--dsi-blue) 42%, transparent); }
.dsi-bar__label {
  position: relative;
  z-index: 1;
  display: block;
  padding-left: 8px;
  font-family: var(--dsi-font-mono);
  font-size: 10.5px;
  line-height: 22px;
  color: var(--dsi-ink-2);
}

/* ---------- 10. 编年史时间线 ---------- */
.dsi-timeline {
  position: relative;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 420px;
  overflow: auto;
}
.dsi-timeline::before {
  content: "";
  position: absolute;
  left: 76px;
  top: 8px;
  bottom: 8px;
  width: 1px;
  background: var(--dsi-line-2);
}
.dsi-timeline li {
  position: relative;
  display: grid;
  grid-template-columns: 76px 92px minmax(0, 1fr);
  align-items: start;
  gap: 0 12px;
  padding: 9px 0;
  border-bottom: 1px dotted var(--dsi-line);
}
.dsi-timeline li::before {
  content: "";
  position: absolute;
  left: 72px;
  top: 14px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--dsi-pin);
  box-shadow: 0 0 0 2px var(--dsi-paper);
}
.dsi-timeline__seq {
  padding-right: 4px;
  text-align: right;
  font-family: var(--dsi-font-mono);
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--dsi-ink-3);
}
.dsi-timeline__type {
  max-width: 88px;
  padding: 1px 7px;
  overflow: hidden;
  border: 1px solid var(--dsi-line-2);
  border-radius: var(--dsi-radius-paper);
  background: var(--dsi-paper-2);
  color: var(--dsi-ink-2);
  font-size: 10px;
  line-height: 1.5;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dsi-timeline__label {
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--dsi-ink-2);
}

/* ---------- 11. 卷宗封面 ---------- */
.dsi-head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px;
  background: var(--dsi-paper-2);
  border: 1px solid var(--dsi-line);
  border-left: 6px solid var(--dsi-spine);
  box-shadow: var(--dsi-shadow-paper);
}
.dsi-head::before {
  content: "";
  position: absolute;
  top: -8px;
  left: 50%;
  width: 62px;
  height: 16px;
  margin-left: -31px;
  background: var(--dsi-tape);
  border-left: 1px dashed var(--dsi-tape-edge);
  border-right: 1px dashed var(--dsi-tape-edge);
  transform: rotate(-2.2deg);
  pointer-events: none;
}
.dsi-head h2 {
  margin: 0;
  font-family: var(--dsi-font-title);
  font-size: 34px;
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: .01em;
  color: var(--dsi-ink);
  overflow-wrap: anywhere;
}
.dsi-head .dsi-evidence {
  flex: 0 0 auto;
  padding: 3px 10px;
  border: 2px solid var(--dsi-pin);
  border-radius: var(--dsi-radius-paper);
  color: var(--dsi-pin);
  font-size: 11px;
  letter-spacing: .1em;
  transform: rotate(-6deg);
}

/* 单实例：裸 h2 也按卷宗封面处理。 */
.dsi-view--instance > h2 {
  position: relative;
  margin: 0;
  padding: 18px 20px;
  background: var(--dsi-paper-2);
  border: 1px solid var(--dsi-line);
  border-left: 6px solid var(--dsi-spine);
  box-shadow: var(--dsi-shadow-paper);
  font-family: var(--dsi-font-title);
  font-size: 34px;
  font-weight: 700;
  line-height: 1.15;
  color: var(--dsi-ink);
  overflow-wrap: anywhere;
}
.dsi-view--instance > h2::before {
  content: "";
  position: absolute;
  top: -8px;
  left: 50%;
  width: 62px;
  height: 16px;
  margin-left: -31px;
  background: var(--dsi-tape);
  border-left: 1px dashed var(--dsi-tape-edge);
  border-right: 1px dashed var(--dsi-tape-edge);
  transform: rotate(-2.2deg);
  pointer-events: none;
}

/* ---------- 12. 五格档案夹（单实例） ---------- */
.dsi-view--instance {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--dsi-gap);
}
.dsi-view--instance > * { grid-column: 1 / -1; }
.dsi-view--instance > .dsi-card { grid-column: auto; }
.dsi-view--instance > .dsi-card:nth-of-type(n+6) { grid-column: 1 / -1; }
.dsi-view--instance > .dsi-card .dsi-card__head {
  min-height: 36px;
  padding: 0 11px;
  border-bottom: 1px solid var(--dsi-line-2);
}
.dsi-view--instance > .dsi-card .dsi-card__title { font-size: 13px; }
.dsi-view--instance > .dsi-card:nth-of-type(1) .dsi-card__head { background: var(--dsi-note-1); }
.dsi-view--instance > .dsi-card:nth-of-type(2) .dsi-card__head { background: var(--dsi-note-2); }
.dsi-view--instance > .dsi-card:nth-of-type(3) .dsi-card__head { background: var(--dsi-note-3); }
.dsi-view--instance > .dsi-card:nth-of-type(4) .dsi-card__head { background: var(--dsi-note-4); }
.dsi-view--instance > .dsi-card:nth-of-type(5) .dsi-card__head { background: var(--dsi-note-5); }
.dsi-view--instance > .dsi-card .dsi-card__body { padding: 10px 11px; }
.dsi-view--instance > .dsi-card .dsi-table { table-layout: fixed; }
.dsi-view--instance > .dsi-card .dsi-table th {
  padding: 3px 4px;
  font-size: 8.5px;
}
.dsi-view--instance > .dsi-card .dsi-table td {
  padding: 6px 4px;
  font-size: 11.5px;
  overflow-wrap: anywhere;
}
.dsi-view--instance > .dsi-card:nth-of-type(n+6) .dsi-table { table-layout: auto; }

/* 单实例的句子列表：黄色批注便签。 */
.dsi-view--instance > .dsi-list {
  padding: 14px 16px 14px 32px;
  background: var(--dsi-note-1);
  border: 1px solid var(--dsi-line);
  box-shadow: var(--dsi-shadow-note);
  transform: rotate(-0.6deg);
}

/* ---------- 13. 会话列表：表格转五色便签墙 ---------- */
.dsi-view--sessions > .dsi-table {
  display: block;
  background: none;
  border: 0;
  box-shadow: none;
}
.dsi-view--sessions > .dsi-table > thead { display: none; }
.dsi-view--sessions > .dsi-table > tbody {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(248px, 1fr));
  gap: var(--dsi-gap);
}
.dsi-view--sessions > .dsi-table > tbody > tr {
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-content: start;
  gap: 5px 10px;
  padding: 16px 16px 14px;
  background: var(--dsi-note-1);
  border: 1px solid var(--dsi-line);
  border-radius: var(--dsi-radius-paper);
  box-shadow: var(--dsi-shadow-note);
  transform: rotate(-0.7deg);
  transition: transform .16s ease-out, box-shadow .16s ease-out;
}
.dsi-view--sessions > .dsi-table > tbody > tr:nth-child(5n+2) { background: var(--dsi-note-2); transform: rotate(0.6deg); }
.dsi-view--sessions > .dsi-table > tbody > tr:nth-child(5n+3) { background: var(--dsi-note-3); transform: rotate(-0.4deg); }
.dsi-view--sessions > .dsi-table > tbody > tr:nth-child(5n+4) { background: var(--dsi-note-4); transform: rotate(0.8deg); }
.dsi-view--sessions > .dsi-table > tbody > tr:nth-child(5n+5) { background: var(--dsi-note-5); transform: rotate(-0.5deg); }
.dsi-view--sessions > .dsi-table > tbody > tr:hover {
  transform: rotate(0deg) translateY(-3px);
  box-shadow: var(--dsi-shadow-note-hover);
}
.dsi-view--sessions > .dsi-table > tbody > tr > td {
  display: block;
  padding: 0;
  border: 0;
  background: transparent;
  font-size: 12px;
  line-height: 1.45;
  color: var(--dsi-ink-2);
  overflow-wrap: anywhere;
}
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(1) {
  grid-column: 1 / -1;
  font-family: var(--dsi-font-title);
  font-size: 16px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--dsi-ink);
}
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(2) {
  grid-column: 1 / -1;
  margin-bottom: 3px;
  font-size: 10.5px;
  color: var(--dsi-ink-3);
}
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(3),
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(4),
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(5),
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(6) {
  font-family: var(--dsi-font-mono);
  font-size: 12.5px;
  color: var(--dsi-ink);
}
/* 卡片模式每一行都堆成一块，字段名必须跟着数字走，否则第 7、8 列只剩裸数字。
   标签直接取表头的文字（td 的 data-label），不再逐个 nth-child 写死中文：
   这样漏一列不会悄悄发生，切语言时标签也自动跟着表头变。 */
.dsi-view--sessions > .dsi-table > tbody > tr > td::before {
  content: attr(data-label) " ";
  font-family: var(--dsi-font-body);
  font-size: 8px;
  letter-spacing: .1em;
  color: var(--dsi-ink-3);
}
/* 第 1、2 列是卡片的标题与项目名，自己带语义，不再加字段名。 */
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(1)::before,
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(2)::before { content: none; }
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(7) {
  grid-column: 1 / -1;
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--dsi-ink-3);
}
.dsi-view--sessions > .dsi-table > tbody > tr > td:nth-child(8) {
  grid-column: 1 / -1;
  font-size: 10.5px;
  color: var(--dsi-ink-3);
}

/* ---------- 14. 单技能与单会话的并排纸卡 ---------- */
.dsi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: var(--dsi-gap);
}
.dsi-view--skill > .dsi-grid {
  grid-column: 1 / -1;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.dsi-view--session > .dsi-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); }

/* ---------- 15. 控件、徽标、状态 ---------- */
.dsi-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  background: var(--dsi-paper-2);
  border: 1px solid var(--dsi-line-2);
  border-radius: var(--dsi-radius-paper);
  box-shadow: var(--dsi-shadow-control);
  color: var(--dsi-ink-2);
  font-family: var(--dsi-font-body);
  font-size: 12px;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
  transition: background .16s ease-out, color .16s ease-out, transform .12s ease-out;
}
.dsi-btn:hover { background: var(--dsi-paper-3); color: var(--dsi-ink); }
.dsi-btn:active { transform: translateY(1px); }
.dsi-btn[disabled] { opacity: .55; cursor: default; }

.dsi-link {
  color: var(--dsi-ink);
  text-decoration: underline;
  text-decoration-color: var(--dsi-line-2);
  text-underline-offset: 3px;
  transition: color .15s ease-out;
}
.dsi-link:hover { color: var(--dsi-pin); }

.dsi-muted {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--dsi-ink-3);
}
.dsi-notice {
  margin: 0;
  padding: 8px 12px;
  background: var(--dsi-paper-2);
  border-left: 3px solid var(--dsi-amber);
  color: var(--dsi-ink-2);
  font-size: 11.5px;
  line-height: 1.5;
}
.dsi-state {
  padding: 18px;
  background: var(--dsi-paper-2);
  border: 1px dashed var(--dsi-line-2);
  border-radius: var(--dsi-radius-paper);
  color: var(--dsi-ink-3);
  font-size: 12px;
  text-align: center;
}
.dsi-state--error { color: var(--dsi-rust-ink); border-color: var(--dsi-rust); }
.dsi-progress {
  padding: 6px 10px;
  background: var(--dsi-paper-2);
  border: 1px dashed var(--dsi-line-2);
  color: var(--dsi-ink-2);
  font-size: 11px;
}
.dsi-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }

.dsi-evidence {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  background: var(--dsi-paper-2);
  border: 1px solid var(--dsi-line-2);
  border-radius: var(--dsi-radius-paper);
  color: var(--dsi-ink-2);
  font-size: 10px;
  line-height: 1.5;
  letter-spacing: .02em;
  white-space: nowrap;
}
.dsi-evidence[data-kind="inference"] { color: var(--dsi-amber-ink); border-color: var(--dsi-amber); }
.dsi-evidence[data-kind="estimate"] { color: var(--dsi-violet-ink); border-color: var(--dsi-violet); }
.dsi-evidence[data-kind="association"] { color: var(--dsi-teal); border-color: var(--dsi-teal); }
.dsi-evidence[data-kind="missing"] { color: var(--dsi-ink-3); border-style: dashed; }
.dsi-evidence[data-reason="not-captured"] { color: var(--dsi-rust-ink); border-color: var(--dsi-rust); border-style: dashed; }
.dsi-evidence[data-reason="unobservable"] { color: var(--dsi-ink-3); border-style: dashed; }
.dsi-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 0;
  border-radius: var(--dsi-radius-paper);
  background: var(--dsi-paper-3);
  color: var(--dsi-ink-2);
  font-size: 10px;
  line-height: 1.5;
  white-space: nowrap;
}
.dsi-badge--error { background: var(--dsi-note-3); color: var(--dsi-rust-ink); }
.dsi-badge--warn { background: var(--dsi-note-1); color: var(--dsi-amber-ink); }
.dsi-badge--info { background: var(--dsi-note-4); color: var(--dsi-ink-2); }

.dsi-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.dsi-list li::marker { color: var(--dsi-pin); }

.dsi-settings {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  background: var(--dsi-paper-3);
  border: 1px solid var(--dsi-line-2);
  box-shadow: var(--dsi-shadow-paper);
  font-size: 12px;
}
.dsi-settings__row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: baseline;
  padding-bottom: 6px;
  border-bottom: 1px dotted var(--dsi-line-2);
}

/* ---------- 16. 容器查询：按插件可用宽度收放，不按浏览器宽度 ---------- */
@container dsi (max-width: 1100px) {
  .dsi-view { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .dsi-view--overview > .dsi-card { grid-column: 1 / -1; }
  .dsi-view--overview > .dsi-grid {
    grid-column: 1 / -1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dsi-view > .dsi-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsi-view--overview > .dsi-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsi-view--session > .dsi-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsi-view--instance { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsi-view--instance > .dsi-card:nth-of-type(n+6) { grid-column: 1 / -1; }
}

@container dsi (max-width: 820px) {
  .dsi-view { grid-template-columns: minmax(0, 1fr); }
  .dsi-view > * { grid-column: 1 / -1; }
  .dsi-view--overview > .dsi-card,
  .dsi-view--overview > .dsi-grid { grid-column: 1 / -1; }
  .dsi-view--overview > .dsi-grid { grid-template-columns: 1fr; }
  .dsi-view--instance { grid-template-columns: minmax(0, 1fr); }
  .dsi-view--skill > .dsi-grid { grid-template-columns: 1fr; }
  .dsi-head h2, .dsi-view--instance > h2 { font-size: 26px; }
  .dsi-header__title { font-size: 20px; }
  .dsi-view--skills { overflow-x: auto; }
  .dsi-view--skills > .dsi-table { min-width: 840px; }
}

@container dsi (max-width: 560px) {
  .dsi-view > .dsi-kpis,
  .dsi-view--overview > .dsi-kpis,
  .dsi-view--session > .dsi-kpis,
  .dsi-more .dsi-kpis { grid-template-columns: minmax(0, 1fr); }
  .dsi-view--overview > .dsi-kpis .dsi-kpi { border-right: 0; }
  .dsi-header { flex-direction: column; align-items: stretch; }
  .dsi-header__actions { width: 100%; }
  .dsi-nav { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; }
  .dsi-view--sessions > .dsi-table > tbody {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* ---------- 17. 只允许 hover/按压过渡；尊重系统减少动态偏好 ---------- */
@media (prefers-reduced-motion: reduce) {
  .dsi-root * { transition: none !important; }
}
`

    /**
     * 插件入口。注册的东西都有对应的清理函数，顺序与注册相反（Cordis effect
     * 的语义），所以页面卸载后：样式移除、两个槽位撤销、中央面板若正停在
     * 本页则收回到默认面板（否则会留一张空白页）。
     *
     * 注意两个槽位的 key 契约：
     *   main 槽的 key === 侧栏项的 id === 'dsh-skill-review'，
     *   宿主就是靠这个相等关系，在点击侧栏图标时选中这个 main 页。
     */
    function apply(ctx) {
      T = ctx.locale.bind(NS)
      WORKSPACE = typeof ctx.get === 'function' ? (ctx.get('uiWorkspace') || null) : null
      ctx.effect(() => {
        const disposeLocale = ctx.locale.register(NS, DICT)
        return () => disposeLocale()
      }, `${ID}: locale`)
      ctx.effect(() => {
        const target = globalThis.document
        if (!target || typeof target.createElement !== 'function') return undefined
        const style = target.createElement('style')
        style.setAttribute('data-plugin', ID)
        style.textContent = CSS
        target.head.appendChild(style)
        return () => style.remove()
      }, `${ID}: styles`)
      ctx.slots.inject('main', () => {
        const disposeSlot = ctx.slots.register({ name: 'main', key: ID, locale: NS }, MainView)
        return () => {
          try {
            disposeSlot?.()
          } finally {
            // 卸载时若中央面板正停在本插件页，收回到默认面板，避免留一张空白页。
            try {
              const layout = typeof ctx.get === 'function' ? ctx.get('layout') : null
              const active = layout?.panelInfo?.getSnapshot?.()?.activePanelId
              if (active === ID) layout.selectPanel(null)
            } catch {
              // 面板服务不在时不阻塞卸载。
            }
          }
        }
      })
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: ID,
        order: 30,
        label: () => T('nav.title'),
        locale: NS,
      }, SidebarIcon))
    }

    exports.apply = apply
    exports.inject = inject
    exports.__test__ = {
      DICT, CSS, parseHash, MainView, SidebarIcon, Settings,
      OverviewView, SkillsView, SkillView, SessionsView, SessionView, InstanceView,
      rateText, fmt, api,
    }
    return module.exports
  },
})

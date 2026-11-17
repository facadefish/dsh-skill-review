/**
 * 任务类型 / 任务阶段的**推定**（§7）。
 *
 * 这一层永远不声称事实：输出一定带 `confidence`（高/中/低）和 `basis`
 * （命中的信号原文），UI 必须把「推定」徽标挂在旁边。规则故意保守：
 * 只认三类互相独立的信号——技能名、工具名、用户原话关键词。
 *
 * 文案只描述命中，不写因果（不出现 导致/带来/促成）。
 *
 * @module lib/classify
 */
export const TASK_TYPES = Object.freeze([
  '前端实现', '文档写作', '代码审查', '重构', '调试', '调研',
  '数据分析', '办公文档', '图像视频', '插件开发', '其它',
])

export const PHASES = Object.freeze([
  '计划形成', '信息收集', '实现', '验证', '收尾', '不确定',
])

/** 每条规则：技能名（强）、工具名（强）、用户原话（弱）。 */
const TASK_RULES = [
  {
    label: '图像视频',
    skills: [/video-shotcraft/, /sanguo-shuoshu/, /thai-commerce/, /comfyui/, /image/i, /magpie/],
    tools: [/generate_image/, /edit_image/, /generate_video/, /comfyui/],
    words: [/视频|镜头|分镜|渲染|海报|图片|生图|配音|音效/],
  },
  {
    label: '办公文档',
    skills: [/^office/, /^univer/, /^docx$/, /^pptx$/, /^xlsx$/, /pdf/],
    tools: [/^univer_/, /officecli/, /print_pdf/, /export_pdf/],
    words: [/文档|表格|幻灯|演示|周报|简历|合同|Word|Excel|PPT/i],
  },
  {
    label: '插件开发',
    skills: [/cordis/, /plugin/, /dsh-/],
    tools: [/plugin_manager/, /cordis_inspect/, /mcp__/],
    words: [/插件|宿主|slot|bundle|preset/i],
  },
  {
    label: '前端实现',
    skills: [/frontend-design/, /answer-me-with-html/, /html-anything/],
    tools: [/write/, /edit/, /read_image/],
    words: [/前端|页面|组件|样式|布局|React|CSS|HTML|交互/i],
  },
  {
    label: '数据分析',
    skills: [/analyze/, /dataviz/, /chart/],
    tools: [/chart/, /echart/, /plot/, /cohorts?/],
    words: [/数据|统计|指标|报表|分组|趋势|留存/],
  },
  {
    label: '调试',
    skills: [/diagnose/, /debug/, /pua/],
    tools: [/bash/, /grep/, /inspect/],
    words: [/报错|崩溃|失败|异常|debug|traceback|EPERM|不生效/i],
  },
  {
    label: '代码审查',
    skills: [/review/],
    tools: [/git_diff/, /grep/, /read/],
    words: [/审查|评审|review|风险|漏洞|代码质量/i],
  },
  {
    label: '重构',
    skills: [/refactor/],
    tools: [/edit/, /write/],
    words: [/重构|拆分|梳理|迁移|整理结构/],
  },
  {
    label: '文档写作',
    skills: [/neat-freak/, /leader/, /pm-skills/],
    tools: [/write/, /edit/],
    words: [/写文档|README|说明|手册|整理成|起草|方案/],
  },
  {
    label: '调研',
    skills: [/research/, /anysearch/, /browser-skill/, /kimi-webbridge/],
    tools: [/web_search/, /web_fetch/, /research/, /multi_search/, /free_search_test/],
    words: [/调研|比较|选型|最新|查一下|搜一下|资料/],
  },
]

const PHASE_RULES = [
  { label: '计划形成', skills: [/leader/, /plan/], tools: [/plan/], words: [/计划|方案|拆解/] },
  { label: '信息收集', skills: [/research/, /anysearch/], tools: [/web_search/, /web_fetch/, /research/, /read/, /grep/, /glob/], words: [/调研|查找|收集/] },
  { label: '实现', skills: [/frontend-design/, /video-shotcraft/], tools: [/write/, /edit/, /apply_patch/, /str_replace/], words: [/实现|写|搭|改/] },
  { label: '验证', skills: [/diagnose/, /pua/], tools: [/test/, /lint/, /verify/, /bash/], words: [/测试|验证|跑一下|检查/] },
  { label: '收尾', skills: [/neat-freak/], tools: [/todo/, /workspace_changes/], words: [/收尾|整理|交付|提交/] },
]

function hitCount(list, value) {
  if (typeof value !== 'string' || value.length === 0) return 0
  return list.reduce((count, pattern) => (pattern.test(value) ? count + 1 : count), 0)
}

function collect(record) {
  const skills = [...new Set((record?.instances ?? []).map(instance => instance.skill).filter(Boolean))]
  const tools = Object.keys(record?.tools ?? {})
  const words = [record?.firstUserText, record?.lastUserText]
    .filter(text => typeof text === 'string' && text.length > 0)
  return { skills, tools, words }
}

/**
 * @param {object} record `analyzeSession` 的返回值
 * @returns {{label: string, confidence: '高'|'中'|'低', basis: string[]}}
 */
export function classifyTaskType(record) {
  const { skills, tools, words } = collect(record)
  const scored = TASK_RULES.map(rule => {
    const basis = []
    const families = new Set()
    let score = 0
    for (const skill of skills) if (hitCount(rule.skills, skill) > 0) { score += 1; families.add('skill'); basis.push(`技能 ${skill}`) }
    for (const tool of tools) if (hitCount(rule.tools, tool) > 0) { score += 0.8; families.add('tool'); basis.push(`工具 ${tool}`) }
    for (const text of words) if (hitCount(rule.words, text) > 0) { score += 0.4; families.add('words'); basis.push('原话关键词') }
    return { label: rule.label, score, basis: [...new Set(basis)], families: families.size }
  }).sort((a, b) => b.score - a.score)

  const top = scored[0]
  const second = scored[1]
  if (!top || top.score === 0) return { label: '其它', confidence: '低', basis: ['无命中信号'] }
  const tie = second && Math.abs(second.score - top.score) < 1e-9
  const confidence = tie ? '低'
    : top.score >= 2 && top.families >= 2 ? '高'
      : top.score >= 1.2 ? '中'
        : '低'
  return {
    label: top.label,
    confidence,
    basis: tie ? [...new Set([...top.basis, ...second.basis])].slice(0, 6) : top.basis.slice(0, 6),
  }
}

/**
 * 阶段取「会话末尾正在做什么」：plan mode / todo 收尾 / 工具形态。
 * @param {object} record
 * @returns {{label: string, confidence: '高'|'中'|'低', basis: string[]}}
 */
export function classifyPhase(record) {
  const { skills, tools, words } = collect(record)
  const plans = record?.plans ?? []
  const todoWrites = record?.todoWrites ?? []
  const lastPlan = plans.length > 0 ? plans[plans.length - 1] : null
  const lastTodos = todoWrites.length > 0 ? todoWrites[todoWrites.length - 1].todos : []

  const basis = []
  if (lastPlan?.active === true) {
    basis.push('末尾处于计划模式')
    return { label: '计划形成', confidence: basis.length >= 1 ? '中' : '低', basis }
  }

  if (lastTodos.length > 0) {
    const done = lastTodos.filter(todo => todo.status === 'completed').length
    basis.push(`末次待办 ${done}/${lastTodos.length} 已完成`)
    if (done === lastTodos.length) {
      const open = (record?.instances ?? []).filter(i => i.activity === 'pending').length
      if (open === 0) return { label: '收尾', confidence: '高', basis }
      return { label: '收尾', confidence: '中', basis }
    }
  }

  const scored = PHASE_RULES.map(rule => {
    const hits = []
    let score = 0
    for (const skill of skills) if (hitCount(rule.skills, skill) > 0) { score += 1; hits.push(`技能 ${skill}`) }
    for (const tool of tools) if (hitCount(rule.tools, tool) > 0) { score += 0.8; hits.push(`工具 ${tool}`) }
    for (const text of words) if (hitCount(rule.words, text) > 0) { score += 0.4; hits.push('原话关键词') }
    return { label: rule.label, score, hits: [...new Set(hits)] }
  }).sort((a, b) => b.score - a.score)

  const top = scored[0]
  if (!top || top.score === 0) return { label: '不确定', confidence: '低', basis: ['无命中信号'] }
  return {
    label: top.label,
    confidence: top.score >= 1.6 ? '高' : top.score >= 0.8 ? '中' : '低',
    basis: top.hits.slice(0, 6),
  }
}

/** 两个分类一起算，索引器只需要调一次。 */
export function classifySession(record) {
  return { taskType: classifyTaskType(record), phase: classifyPhase(record) }
}
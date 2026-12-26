import { createHash } from 'node:crypto'

const extras = ['排序','筛选','分页','登录','权限管理','数据库','部署','导出','动画','移动端']

export function setScope(clock, request) {
  clock.singleExample = /单文件|同一\s*(?:个)?\s*html|简单.{0,60}(?:示例|样式|html)/i.test(request)
  clock.optional = extras.filter(item => !request.includes(item))
  clock.risky = /生产库|生产环境|批量删除|写回|数据迁移|不可逆/.test(request)
  clock.readOnly = /只读|只(?:需|做|要)?(?:分析|评估|检查|排查|研究|审查)|不(?:要|需)?(?:修改|改动|写入|动代码)/.test(request) ||
    /调研|分析|研究|检索|查询|排查|审查|评估|解释|对比/.test(request) && !/生成|实现|优化|修改|修复|创建|开发|写入/.test(request)
  clock.largeWork = /多模块|跨模块|全量|批量|多文件|端到端|全链路/.test(request)
  clock.localEdit = /仅改|只改|仅修改|只修改|仅调整|只调整/.test(request)
  clock.medium = /svg|矢量|绘制|画一/i.test(request) ? 'graphic' : /html|网页|页面|大屏|前端/i.test(request) ? 'web' : /报表|数据库|sql|excel|csv/i.test(request) ? 'data' : clock.category
  clock.intent = clock.readOnly ? 'inspect' : /修复|修改|调整|优化/.test(request) ? 'edit' : /转换|整理|导出/.test(request) ? 'convert' : 'create'
  clock.implement = !clock.readOnly && /生成|制作|实现|优化|修改|开发|修复|调整|创建|绘制|重构|整理成|导出|设计|编写/.test(request)
  clock.detailed = /逐[张套页项]|每[张套页]都|精调|逐一|逐个|反复调整|多轮排版/.test(request)
}

export function responseReference(clock) {
  if (!clock.calls) return undefined
  if (clock.strategy === '深入' || clock.largeWork || clock.risky || clock.detailed) return 30
  if (clock.localEdit || clock.strategy === '轻量' && clock.intent === 'edit') return 4
  if (clock.strategy === '轻量' || clock.singleExample || clock.intent === 'convert') return 8
  return 15
}

export function budgetOf(clock) {
  if (clock.generationBudget) return {value:clock.generationBudget,source:'模型'}
  if (!clock.calls) return {}
  const typical = clock.strategy === '深入' || clock.largeWork || clock.risky ? 30000 : clock.strategy === '轻量' ? 10000 : clock.singleExample ? 15000 : 20000
  if (clock.historyBudget && !clock.changedModel) return {value:Math.max(2000,Math.min(typical,clock.historyBudget)),source:'历史参考'}
  return {value:typical,source:'规则参考'}
}

export function readPlan(clock, line) {
  const plan = line.trim().split(/必交项|验收方式|→/)[0]
  const mode = plan.match(/(?:^|[｜|，,；;\n]\s*|模式[：:]\s*)(轻量|标准|深入)(?:模式)?(?=\s|[｜|，,；;。]|$)/)?.[1]
  if (mode) clock.strategy ??= mode
  const fields = plan.split(/[｜|；;\n]/).map(field => field.trim())
  const implicit = /^预计[：:\s]*\d/.test(plan) && mode
  const field = fields.find(value => /^(?:(?:本轮)?(?:生成|输出)?预算|输出约)/.test(value)) ?? (implicit && fields.find(value => /^[约~～≈]\s*\d/.test(value)))
  const budget = field && field.match(/^(?:(?:本轮)?(?:生成|输出)?预算|输出)?[：:\s约~～≈]*(\d+(?:[，,]\d{3})*(?:\.\d+)?)\s*(万|k)?\s*tokens?(?=\s|[。,.，]|$)/i)
  if (budget) {
    const value = Number(budget[1].replace(/[，,]/g,'')) * (budget[2] === '万' ? 10000 : budget[2] ? 1000 : 1)
    if (Number.isSafeInteger(value) && value > 0) clock.generationBudget ??= value
  }
  if (clock.singleExample && !clock.extensions) {
    clock.extensions = clock.optional.filter(item => line.includes(item) && !new RegExp(`(?:不做|不加|不含|无需|不实现)${item}`).test(line))
  }
}

export function finishProbeStep(review) {
  const current = review.stepTools === 1 ? review.singleRead : undefined
  review.splitReads = Boolean(current && review.previousRead && current !== review.previousRead)
  review.previousRead = current
  review.stepTools = 0
  review.singleRead = undefined
}

export function trackProbe(review, exec, script, output) {
  if (!review.firstEdit && !review.firstCheck && !exec.arguments?.env && !exec.arguments?.cwd && !exec.arguments?.workdir &&
    /^(?:Get-Content|cat|head|tail|Get-Location|pwd|Get-ChildItem|ls|dir|Get-Command|where.exe|which|(?:node|python|java|git) --version)\b[^;&|<>`$\r\n]*$/i.test(script.trim())) {
    review.singleRead = createHash('sha256').update(script.trim()).digest('hex')
  }
  if (!/^\s*(?:ls|pwd|dir|Get-Location|Get-ChildItem|Get-Content|rg|cat|head|tail|git\s+(?:status|diff))\b/i.test(script)) return
  const signature = createHash('sha256').update(JSON.stringify([exec.name,exec.arguments.cwd,exec.arguments.workdir,script.trim()])).update(output).digest('hex')
  const probes = review.probes ??= new Map()
  if (probes.size >= 32 && !probes.has(signature)) probes.delete(probes.keys().next().value)
  const count = (probes.get(signature) ?? 0) + 1
  probes.set(signature,count)
  if (count >= 3) review.stalled = true
}

export function efficiencyHint(clock, review) {
  if (!clock || clock.end != null) return ''
  const sent = clock.signals ??= new Set()
  const hints = []
  function add(label, text) {
    if (sent.has(label) || hints.length >= 2) return
    sent.add(label)
    hints.push(text)
  }
  if (clock.risky && clock.strategy === '轻量') add('风险核对','涉及高风险操作，核实授权、影响范围与恢复方案，不能以轻量为由省略。')
  const evidence = review.checks?.size || (review.layoutChecked && review.imagesSinceEdit) || (review.revision?.rendered && /一致|无缺失/.test(review.revision.check))
  if (evidence && !review.failedCheck && !review.defects?.size && !clock.streak && !review.fineTune && !review.detailedVisual && !clock.risky && !sent.has('核对交付')) {
    add('核对交付','合并核对已有证据，单次构建或预览不能证明全部通过。仅补未覆盖项，全部满足即交付。')
    return hints.join('\n')
  }
  const complex = clock.strategy === '深入' || clock.largeWork || clock.risky || clock.readOnly || clock.detailed
  if (review.splitReads && !complex && !sent.has('连续探查')) add('合并探查','已分轮只读探查。剩余独立同权限读取同轮发出，有依赖则分开。')
  if (clock.extensions?.length) add('范围核对',`计划中的${clock.extensions.join('、')}未在原需求中明确提出。只保留必需部分，不扩展业务功能。`)
  const threshold = clock.strategy === '深入' ? 30000 : clock.singleExample || clock.strategy === '轻量' ? 10000 : 20000
  const limit = budgetOf(clock).value
  const phases = clock.phases
  const batch = review.lastBatch
  const productive = batch?.changed || batch?.verified
  if (productive && !batch.failed) return hints.join('\n')
  const repeated = review.stalled || review.idle >= 2 || review.probeRounds >= 3
  if (limit && phases && !clock.usage.missing) {
    if (!complex && (!batch || repeated) && !phases.生成 && phases.准备 >= Math.max(2000,limit * 0.25)) add('准备偏重',`准备阶段输出 ${phases.准备} Token。只补会改变实施方案的关键信息；依赖明确后集中实施。`)
    if (phases.生成 >= limit && clock.lastPhase === '生成' && clock.calls) add('生成偏重','制作阶段已达到整轮参考预算。保留已完成的产物，只做必要局部修改。')
    if (phases.验证 >= Math.max(3000,limit * 0.4) && phases.验证 > clock.output * 0.35) add('验证偏重','验收投入较高。复用已通过证据，仅复验改动处和未覆盖风险。')
    if (phases.收尾 >= Math.max(1000,limit * 0.15) && clock.calls) add('收尾偏重','只交付结果与尚未覆盖的明确风险，不追加总结或新功能。')
  }
  if (!sent.has('生成偏重') && (!batch || repeated || batch.failed) && (clock.peak >= threshold || (limit && !clock.usage.missing && clock.output >= limit))) {
    add('生成量偏高',`单次峰值 ${clock.peak}，累计输出 ${clock.output} Token${limit ? `，参考预算 ${limit}` : ''}。复用已有内容，仅补必交项和必要验证，避免重发全文。`)
  }
  if (review.stalled) add('重复探查','同一探查已三次返回相同内容。复用结果，转向尚未解决的具体问题。')
  if (!sent.has('核对交付') && !review.detailedVisual && !review.fineTune && (review.samePreview || (review.imagesSinceEdit >= 3 && (clock.singleExample || clock.strategy === '轻量')))) {
    add('预览复查', '当前版本已有多次预览。合并核对未覆盖项，除非有缺陷、变化或明确要求，不重复看图。')
  }
  return hints.join('\n')
}

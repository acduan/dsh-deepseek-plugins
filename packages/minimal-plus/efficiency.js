import { createHash } from 'node:crypto'

const extras = ['排序','筛选','分页','登录','权限管理','数据库','部署','导出','动画','移动端']

export function setScope(clock, request) {
  clock.singleExample = /单文件|同一\s*(?:个)?\s*html|简单.{0,60}(?:示例|样式|html)/i.test(request)
  clock.optional = extras.filter(item => !request.includes(item))
  clock.risky = /生产库|生产环境|批量删除|写回|数据迁移|不可逆/.test(request)
  clock.readOnly = /只读|只(?:需|做|要)?(?:分析|评估|检查|排查|研究|审查)|不(?:要|需)?(?:修改|改动|写入|动代码)/.test(request) ||
    /调研|分析|研究|检索|查询|排查|审查|评估|解释|对比/.test(request) && !/生成|实现|优化|修改|修复|创建|开发|写入/.test(request)
  clock.largeWork = /多模块|跨模块|全量|批量|多文件|端到端|全链路/.test(request)
  clock.medium = /svg|矢量|绘制|画一/i.test(request) ? 'graphic' : /html|网页|页面|大屏|前端/i.test(request) ? 'web' : /报表|数据库|sql|excel|csv/i.test(request) ? 'data' : clock.category
  clock.intent = clock.readOnly ? 'inspect' : /修复|修改|调整|优化/.test(request) ? 'edit' : /转换|整理|导出/.test(request) ? 'convert' : 'create'
  clock.implement = !clock.readOnly && /生成|制作|实现|优化|修改|开发|修复|调整|创建|绘制|重构|整理成|导出|设计|编写/.test(request)
  clock.detailed = /逐[张套页项]|每[张套页]都|精调|逐一|逐个|反复调整|多轮排版/.test(request)
}

export function budgetOf(clock) {
  const history = !clock.changedModel && clock.historyBudget
  if (clock.generationBudget) {
    if (history && clock.generationBudget * 2 < history) return {value:history,source:'历史校准'}
    return {value:clock.generationBudget,source:'模型'}
  }
  if (!clock.calls) return {}
  const typical = clock.strategy === '深入' || clock.largeWork || clock.risky ? 30000 : clock.strategy === '轻量' ? 10000 : clock.singleExample ? 15000 : 20000
  if (history) return {value:Math.max(2000,history),source:'历史参考'}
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

export function recordEfficiency(clock, review) {
  if (!clock || clock.end != null) return
  const signals = clock.signals ??= new Set()
  if (clock.risky && clock.strategy === '轻量') signals.add('风险核对')
  const evidence = review.checks?.size || (review.layoutChecked && review.imagesSinceEdit) || (review.revision?.rendered && /一致|无缺失/.test(review.revision.check))
  if (evidence && !review.failedCheck && !review.defects?.size && !clock.streak) signals.add('已有核验证据')
  if (review.splitReads && !clock.risky && clock.strategy !== '深入') signals.add('分轮探查')
  if (clock.extensions?.length) signals.add('范围核对')
  if (review.stalled) signals.add('重复探查')
  if (review.samePreview) signals.add('预览复查')
  const threshold = clock.strategy === '深入' ? 30000 : clock.singleExample || clock.strategy === '轻量' ? 10000 : 20000
  const limit = budgetOf(clock).value
  const phases = clock.phases
  const diagnosing = !clock.risky && !review.detailedVisual && !review.fineTune && !clock.detailed && !review.failedCheck && !review.defects?.size && !clock.streak && review.idle !== 0
  if (diagnosing && limit && phases && !clock.usage.missing) {
    if (!clock.readOnly && !phases.生成 && phases.准备 >= Math.max(2000,limit * 0.25)) signals.add('准备偏重')
    if (phases.生成 >= limit && clock.lastPhase === '生成' && clock.calls) signals.add('生成偏重')
    if (phases.验证 >= Math.max(3000,limit * 0.4) && phases.验证 > clock.output * 0.35) signals.add('验证偏重')
    if (phases.收尾 >= Math.max(1000,limit * 0.15) && clock.calls) signals.add('收尾偏重')
  }
  if (diagnosing && (clock.peak >= threshold || (limit && !clock.usage.missing && clock.output >= limit))) signals.add('生成量偏高')
}

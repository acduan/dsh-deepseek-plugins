import { documentRequest, isDevelopment } from './protocol.js'
import { readPlan, setScope } from './efficiency.js'
import { createHash } from 'node:crypto'

const categories = { document:'文档', development:'开发', general:'通用' }
const units = { 秒:1, 分钟:60, 分:60, 小时:3600 }
const limit = 20

function messageText(content) {
  return Array.isArray(content) ? content.filter(part => !part?.type || part.type === 'text').map(part => part?.text).join('') : content
}

export function parseEstimate(content) {
  const text = messageText(content)
  if (typeof text !== 'string') return
  const match = text.slice(0, 100).replace(/[＊*]/g, '').match(/^\s*预计[：:\s]*(\d+(?:\.\d+)?)\s*(秒|分钟?|小时)?\s*[-–—~～至到]\s*(\d+(?:\.\d+)?)\s*(秒|分钟?|小时)/)
  if (!match) return
  const low = Number(match[1]) * units[match[2] ?? match[4]]
  const high = Number(match[3]) * units[match[4]]
  if (low > 0 && low <= high && high <= 86400) return { low, high }
}

function updateBudget(clock, text, time) {
  if (typeof text !== 'string') return
  const line = text.slice(0, 500).replace(/[＊*]/g,'')
  if ((!clock.strategy || !clock.generationBudget) && /^\s*(?:预计|(?:本轮)?(?:生成|输出)?预算|输出约|模式[：:]|(?:轻量|标准|深入)模式)/.test(line)) {
    readPlan(clock, line.trim().split('\n',3).join('\n'))
  }
  if (!clock.estimate) {
    const estimate = parseEstimate(line)
    if (!estimate) return
    clock.estimate = estimate
  } else {
    const revision = line.match(/总时长调整为[：:\s]*(.+)/)
    if (!revision) return
    const total = parseEstimate(`预计 ${revision[1]}`)
    if (!total) return
    const used = Math.max(0, Math.round((time - clock.start) / 1000))
    const remaining = parseEstimate(`预计 ${line.match(/剩余[约为：:\s]*(.+)/)?.[1]}`)
    const next = remaining ? {low:used + remaining.low, high:used + remaining.high} : total
    const current = clock.revised ?? clock.estimate
    if (next.high <= used || (next.low === current.low && next.high === current.high)) return
    clock.revised = next
    clock.revisions = (clock.revisions ?? 0) + 1
    clock.adjusted = total.low !== next.low || total.high !== next.high
  }
}

const sampleSchema = {
  parse(value) {
    if (!Array.isArray(value) || value.length > limit || !value.every(row => Array.isArray(row) && (
      (row.length === 2 && row.every(Number.isSafeInteger) && row[0] >= 0 && row[1] > 0) ||
      (row.length === 3 && row.every(seconds => Number.isFinite(seconds) && seconds > 0 && seconds <= 86400) && row[0] <= row[1])))) throw new Error('无效估算记录')
    return value
  },
  safeParse(value) {
    try { return { success:true, data:sampleSchema.parse(value) } }
    catch (error) { return { success:false, error } }
  },
}

function summary(rows) {
  const times = rows.map(row => row[2]).sort((left, right) => left - right)
  const middle = Math.floor(times.length / 2)
  const median = (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2
  const hits = rows.filter(([low, high, actual]) => actual >= low && actual <= high).length
  return `近 ${rows.length} 轮实际中位数 ${Math.round(median)} 秒，估时命中 ${hits}/${rows.length}`
}

function profileKey(clock, request) {
  const selection = clock.selection
  if (!selection?.model) return
  const kind = clock.singleExample ? 'example' : clock.risky ? 'risk' : /修复|修改|调整/.test(request) ? 'edit' : 'other'
  const medium = /svg|矢量|绘制|画一/i.test(request) ? 'graphic' : /html|网页|页面|大屏|前端/i.test(request) ? 'web' : /报表|数据库|sql|excel|csv/i.test(request) ? 'data' : clock.category
  const inspect = /只读|只(?:需|做|要)?(?:分析|评估|检查|排查|研究|审查)|不(?:要|需)?(?:修改|改动|写入|动代码)/.test(request) ||
    /调研|分析|研究|检索|查询|排查|审查|评估|解释|对比/.test(request) && !/生成|实现|优化|修改|修复|创建|开发|写入/.test(request)
  const intent = inspect ? 'inspect' : /修复|修改|调整|优化/.test(request) ? 'edit' : /转换|整理|导出/.test(request) ? 'convert' : 'create'
  const large = /多模块|跨模块|全量|批量|多文件|端到端|全链路/.test(request)
  const profile = [selection.provider, selection.model, selection.reasoningEffort, clock.category, kind,medium,intent,large]
  return 'tokens_' + createHash('sha256').update(JSON.stringify(profile)).digest('hex').slice(0,24)
}

function benchmark(rows) {
  const actual = rows.map(row => row[1]).sort((left,right) => left-right)
  const median = Math.round((actual[Math.floor((rows.length-1)/2)] + actual[Math.floor(rows.length/2)]) / 2)
  const declared = rows.filter(row=>row[0]>0)
  const error = declared.reduce((sum,[budget,used]) => sum + Math.abs(budget-used)/used,0)
  const detail = declared.length ? `，预算平均绝对百分比误差 ${Math.round(error * 100 / declared.length)}%` : ''
  return {median,text:`同模型同类近 ${rows.length} 轮输出中位数 ${median} Token${detail}`}
}

export function createEstimates(ctx) {
  const history = new Map()
  let domain, table
  const fallback = () => {
    table = undefined
    ctx.logger?.warn?.('极简+ 估时记录仅保留在内存中')
  }
  async function load() {
    const storage = ctx.get?.('storageDomain')
    if (!storage?.open) return
    domain = await storage.open({ name:'minimal_plus_estimates', version:1, invalidRecords:'backup-and-skip', tables:{ samples:{ valueSchema:sampleSchema } } })
    table = domain.table('samples')
    for (const [key, rows] of table.entries()) {
      const width = Object.hasOwn(categories,key) ? 3 : /^tokens_[a-f0-9]{24}$/.test(key) ? 2 : 0
      if (width && sampleSchema.safeParse(rows).success && rows.every(row => row.length === width)) history.set(key, rows)
    }
  }
  let pending = load().catch(fallback)
  ctx.effect?.(() => async () => {
    await pending
    await domain?.close?.()
  })

  function observe(clock, event) {
    if (!clock?.category || clock.finished) return
    if (event.type === 'assistant/message') {
      const text = messageText(event.data?.message?.content)
      updateBudget(clock, text, event.time ?? clock.last ?? Date.now())
    }
    if (event.type !== 'turn/end') return
    clock.finished = true
    const data = event.data ?? {}
    const actual = (clock.end - clock.start) / 1000
    const reason = `${data.reason?.kind ?? data.reason} ${data.status} ${data.stopReason}`
    if (data.error || /error|fail/i.test(reason)) clock.outcome = '执行失败'
    else if (data.cancelled || data.aborted || /cancel|abort|interrupt|user.stop|stopped/i.test(reason)) clock.outcome = '已停止'
    if (!(actual > 0 && actual <= 86400) || clock.outcome) return
    const { category, estimate } = clock
    const updates = estimate ? [[category,[estimate.low,estimate.high,actual]]] : []
    if (clock.profile && (clock.generationBudget || clock.calls >= 3) && clock.output > 0 && clock.usage?.missing === 0 && !clock.changedModel &&
      !clock.streak && clock.errors < 3 && !clock.signals?.has('进展停滞') && !clock.signals?.has('收尾停滞')) {
      updates.push([clock.profile,[clock.generationBudget ?? 0,clock.output]])
    }
    for (const [key,sample] of updates) {
      pending = pending.then(async () => {
        const rows = [...(history.get(key) ?? []),sample].slice(-limit)
        history.set(key,rows)
        await table?.put(key,rows)
      }).catch(fallback)
    }
  }

  function reminder(clock, request) {
    if (!clock || clock.end != null) return ''
    if (!clock.category && request) {
      setScope(clock, request)
      clock.category = documentRequest.test(request) ? 'document' : isDevelopment(request) ? 'development' : 'general'
      clock.profile = profileKey(clock,request)
      const samples = history.get(clock.profile)
      if (samples?.length >= 3) {
        const reference = benchmark(samples)
        clock.historyBudget = reference.median
        clock.benchmark = reference.text
        return `${clock.benchmark}。结合实际范围估算，不必用完预算。`
      }
      const rows = history.get(clock.category)
      if (rows?.length >= 3) return `${categories[clock.category]}类${summary(rows)}。仅作校准参考，按本轮复杂度独立估时。`
    }
    return ''
  }

  function report(clock) {
    if (!clock?.category) return ''
    const rows = history.get(clock.category)
    const baseline = rows?.length ? summary(rows) : '暂无样本'
    const prefix = `\n估时（${categories[clock.category]}）：${baseline}。`
    if (!clock.estimate) return prefix + '未识别本轮估时。'
    const { low, high } = clock.estimate
    const elapsed = ((clock.end ?? Date.now()) - clock.start) / 1000
    const result = elapsed > high ? `超时 ${Math.ceil(elapsed - high)} 秒` : clock.end == null ? '进行中' : elapsed < low ? `提前 ${Math.ceil(low - elapsed)} 秒` : '区间内'
    const change = clock.revised ? `修订 ${clock.revisions} 次，当前 ${clock.revised.low}–${clock.revised.high} 秒${clock.adjusted ? '（按已用+剩余校正）' : ''}。` : ''
    return `${prefix}${clock.strategy ?? '未声明'}模式，初估 ${low}–${high} 秒，${clock.end == null ? '已用' : '实际'} ${Math.round(elapsed)} 秒，${result}。${change}`
  }
  return { observe, reminder, report }
}

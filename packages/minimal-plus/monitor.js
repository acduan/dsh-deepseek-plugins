import { randomUUID } from 'node:crypto'
import { registerPanel } from './feedback.js'
import { allocateOutput, newUsage, recordUsage } from './tokens.js'
import { budgetOf, responseReference } from './efficiency.js'

export function startMonitor(start) {
  return {start, calls:0, errors:0, streak:0, busy:0, toolMs:0, output:0, samples:0, responseMs:0, responses:0, modelMs:0, peak:0,
    usage:newUsage(), empty:0,blocked:0,defect:0, phases:{准备:0,生成:0,验证:0,收尾:0}}
}

export function observeResponse(clock, event) {
  if (!clock || clock.end != null || !recordUsage(clock.usage,event)) return
  const tokens = event.data?.usage?.outputTokens
  const duration = clock.last - clock.stepStart
  clock.stepStart = undefined
  clock.firstResponse ??= Math.max(0, clock.last - clock.start)
  clock.responses++
  if (duration > 0) clock.modelMs += duration
  if (!Number.isSafeInteger(tokens) || tokens < 0) return
  allocateOutput(clock,event.data?.message,tokens)
  clock.peak = Math.max(clock.peak, tokens)
  clock.output += tokens
  if (duration > 0) {
    clock.responseMs += duration
    clock.samples += tokens
  }
}

export function toolStarted(clock, now = Date.now()) {
  if (!clock || clock.end != null) return
  if (clock.busy++ === 0) clock.toolStart = now
  clock.calls++
  return clock
}

export function toolFinished(clock, failed, now = Date.now()) {
  if (!clock?.busy || clock.end != null) return
  if (--clock.busy === 0) clock.toolMs += Math.max(0, now - clock.toolStart)
  if (['empty','blocked','defect'].includes(failed)) clock[failed]++
  const error = failed === true || failed === 'error'
  clock.streak = error ? clock.streak + 1 : 0
  if (error) clock.errors++
}

export function snapshot(clock, review, now = Date.now()) {
  if (!clock) return {phase:'等待新任务'}
  const end = clock.end ?? now
  const elapsed = Math.max(0, Math.floor((end - clock.start) / 1000))
  const toolMs = clock.toolMs + (clock.busy ? Math.max(0, end - clock.toolStart) : 0)
  const tools = Math.round(toolMs / 1000)
  const nonTool = Math.max(0, Math.round((end - clock.start - toolMs) / 1000))
  const rate = clock.responseMs ? Number((clock.samples * 1000 / clock.responseMs).toFixed(1)) : null
  const phase = clock.end != null ? clock.outcome ?? '已结束' : clock.busy ? '工具执行中' : review?.closingActive ? '收尾' : review?.checkingVisual ? '视觉核对' : review?.firstCheck ? '验证' : review?.firstEdit ? '生成' : '分析与响应'
  const target = clock.revised ?? clock.estimate
  const budget = target?.high
  const remaining = target && clock.end == null && elapsed < target.high ? [Math.max(0, Math.ceil(target.low - elapsed)), Math.ceil(target.high - elapsed)] : null
  const risk = clock.streak >= 2 ? '连续失败' : elapsed > budget ? (clock.revised ? '超过当前预算' : '超过初估') : ''
  const category = {development:'开发',document:'文档',general:'通用'}[clock.category]
  const reference = budgetOf(clock)
  return {phase, category, elapsed, tools, rate, risk, remaining, initial:clock.estimate, target,
    responseReference:responseReference(clock),batches:review?.batches ?? 0,multi:review?.multi ?? 0,
    partial:review?.partial ?? 0,milestones:review?.milestones ?? 0,repairs:review?.repairs ?? 0,
    budgetSource:reference.source, effectiveBudget:reference.value, empty:clock.empty,blocked:clock.blocked,defect:clock.defect,probes:review?.probeRounds ?? 0,
    purpose:review?.purpose ?? '待识别', idle:review?.idle ?? 0, failures:review?.goal?.failures ?? 0, fallbacks:review?.fallbacks ?? 0,
    delivery:review?.defects?.size || review?.failedCheck ? '核验未通过' : review?.hasEvidence ? '已有部分验收证据' : review?.hasChange ? '已变更，待核验' : '待确认',
    phases:clock.phases, input:clock.usage.input, total:clock.usage.total, missing:clock.usage.missing, derived:clock.usage.derived, incomplete:clock.usage.incomplete,
    cacheRead:clock.usage.cacheRead, cacheWrite:clock.usage.cacheWrite, reasoning:clock.usage.reasoning,
    strategy:clock.strategy, revisions:clock.revisions ?? 0, adjusted:clock.adjusted,
    nonTool, modelSeconds:Math.round(clock.modelMs / 1000), peak:clock.peak, responses:clock.responses,
    signals:[...(clock.signals ?? [])], generationBudget:clock.generationBudget,
    layouts:review?.layouts ?? 0, images:review?.images ?? 0,
    ended:clock.end != null, calls:clock.calls, errors:clock.errors, output:clock.output, validations:review?.validations ?? 0,
    firstResponse:clock.firstResponse == null ? null : Math.round(clock.firstResponse / 1000)}
}

export function monitorCommands(scope, read) {
  const keys = new WeakMap()
  scope.effect(() => scope.commands.register({
    name:'delivery-monitor', description:'打开本会话实时监护面板',
    handler: ({agent}) => {
      const session = agent.session
      if (!keys.has(session)) {
        const key = randomUUID()
        keys.set(session, key)
        scope.effect(() => registerPanel(key, () => read(agent)))
      }
      return {kind:'success', text:keys.get(session)}
    },
  }))
}

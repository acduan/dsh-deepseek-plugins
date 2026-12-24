import { scriptOf } from './execution.js'
import { isEdit } from './workflow.js'

const valid = value => Number.isSafeInteger(value) && value >= 0

export function newUsage() {
  return {steps:0, output:0, missing:0, derived:0, incomplete:0, seen:new Set()}
}

export function recordUsage(counts, event) {
  const id = event.data?.message?.id ?? event.seq
  if (id != null) {
    if (counts.seen.has(id)) return false
    counts.seen.add(id)
    if (counts.seen.size > 2048) counts.seen.delete(counts.seen.values().next().value)
  }
  counts.steps++
  const {inputTokens,outputTokens,totalTokens,cacheReadTokens,cacheWriteTokens,reasoningTokens} = event.data?.usage ?? {}
  const add = (key, value) => { if (valid(value)) counts[key] = (counts[key] ?? 0) + value }
  add('cacheRead',cacheReadTokens)
  add('cacheWrite',cacheWriteTokens)
  add('reasoning',reasoningTokens)
  if (valid(outputTokens)) {
    counts.output += outputTokens
    counts.reportedOutput = counts.output
  } else counts.missing++
  if (valid(totalTokens) && valid(outputTokens) && totalTokens >= outputTokens) {
    add('input',totalTokens - outputTokens)
    add('total',totalTokens)
  } else if (valid(inputTokens) && valid(outputTokens)) {
    const input = inputTokens + (valid(cacheReadTokens) ? cacheReadTokens : 0) + (valid(cacheWriteTokens) ? cacheWriteTokens : 0)
    add('input',input)
    add('total',input + outputTokens)
    counts.derived++
  } else {
    add('total',totalTokens)
    counts.incomplete++
  }
  return true
}

export function usageReport(counts) {
  if (!counts?.steps) return '暂无用量'
  const notes = [counts.derived && `${counts.derived} 次总量估算`, counts.incomplete && `${counts.incomplete} 次字段缺失`].filter(Boolean)
  return `输入 ${counts.input ?? '—'}，输出 ${counts.reportedOutput ?? '—'}，总计 ${counts.total ?? '—'}；缓存读/写 ${counts.cacheRead ?? '—'}/${counts.cacheWrite ?? '—'}，推理 ${counts.reasoning ?? '—'}${notes.length ? `（${notes.join('，')}）` : ''}`
}

function stageOf(call) {
  let args = call.arguments
  if (typeof args === 'string') {
    try { args = JSON.parse(args) } catch { return '准备' }
  }
  const exec = {name:call.name,arguments:args}
  const script = scriptOf(exec)
  if (/^(?:read_image|document_render|document_convert)$/.test(call.name)) return '验证'
  if (/\b(?:audit|verify|check|preview)\.(?:m?js|py|ps1)\b|--screenshot|--dump-dom|Page\.captureScreenshot/i.test(script) && !/\bbuild\.m?js\b/i.test(script)) return '验证'
  if (isEdit(exec, script) || /(?:^|\s)>{1,2}\s*['"]?[\w./\\-]+\.html?\b/i.test(script)) return '生成'
  if (/\b(?:pytest|vitest|jest|playwright test|node --test|(?:mvnw?|gradlew?|npm|pnpm|cargo|go)\s+(?:run\s+)?(?:build|test|verify|lint|check))\b/i.test(script)) return '验证'
  if (/^(?:Remove-Item|rm)\s/i.test(script.trim())) return '收尾'
  return '准备'
}

export function allocateOutput(clock, message, tokens) {
  const calls = Array.isArray(message?.content) ? message.content.filter(part => part?.type === 'tool-call') : []
  const stages = calls.map(stageOf)
  const phase = ['生成','验证','收尾'].find(name => stages.includes(name)) ?? (calls.length ? '准备' : clock.calls ? '收尾' : '生成')
  clock.phases[phase] += tokens
  clock.lastPhase = phase
}

export function tokenReport(clock) {
  const phases = Object.entries(clock.phases).map(([name,value]) => `${name} ${value}`).join('，')
  const budget = clock.generationBudget
  const ratio = budget && !clock.usage.missing && clock.responses ? `，预算使用 ${Math.round(clock.output * 100 / budget)}%` : ''
  const error = ratio && clock.finished && !clock.outcome && clock.output ? `，绝对百分比误差 ${Math.round(Math.abs(clock.output-budget)*100/clock.output)}%` : ''
  return `本轮 Token：${usageReport(clock.usage)}${ratio}${error}。\n阶段输出（推断）：${phases}。${clock.benchmark ?? ''}`
}

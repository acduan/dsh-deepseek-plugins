import { scriptOf } from './execution.js'
import { isEdit } from './workflow.js'
import { purpose } from './progress.js'

const valid = value => Number.isSafeInteger(value) && value >= 0

export function newUsage() {
  return {missing:0, derived:0, incomplete:0, seen:new Set()}
}

export function recordUsage(counts, event) {
  const id = event.data?.message?.id ?? event.seq
  if (id != null) {
    if (counts.seen.has(id)) return false
    counts.seen.add(id)
    if (counts.seen.size > 2048) counts.seen.delete(counts.seen.values().next().value)
  }
  const {inputTokens,outputTokens,totalTokens,cacheReadTokens,cacheWriteTokens,reasoningTokens} = event.data?.usage ?? {}
  const add = (key, value) => { if (valid(value)) counts[key] = (counts[key] ?? 0) + value }
  add('cacheRead',cacheReadTokens)
  add('cacheWrite',cacheWriteTokens)
  add('reasoning',reasoningTokens)
  if (!valid(outputTokens)) counts.missing++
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

function stageOf(call) {
  let args = call.arguments
  if (typeof args === 'string') {
    try { args = JSON.parse(args) } catch { return '准备' }
  }
  const exec = {name:call.name,arguments:args}
  const script = scriptOf(exec)
  return purpose(exec,script,isEdit(exec,script)).phase
}

export function allocateOutput(clock, message, tokens) {
  const calls = Array.isArray(message?.content) ? message.content.filter(part => part?.type === 'tool-call') : []
  const stages = calls.map(stageOf)
  const phase = ['生成','验证','收尾'].find(name => stages.includes(name)) ?? (calls.length ? '准备' : clock.calls ? '收尾' : '生成')
  clock.phases[phase] += tokens
  clock.lastPhase = phase
}

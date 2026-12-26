import { readFile, readdir, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { events } from './session-output.js'
import { createEstimates } from './estimates.js'
import { observeResponse, snapshot, startMonitor, toolFinished, toolStarted } from './monitor.js'
import { classifyResult, scriptOf } from './execution.js'
import { documentStep, isEdit, trackExecution } from './workflow.js'
import { checkClosing, finishProgress, purpose, recordProgress } from './progress.js'
import { finishProbeStep, recordEfficiency } from './efficiency.js'
import { documentRequest, visualRequest } from './protocol.js'

export function* replayTurns(buffer, onlyPlus = false) {
  let id, preset, turn, index = 0, guard = false
  for (const event of events(buffer)) {
    if (event.type === 'session') {
      id = event.id
      preset = event.agentPreset
    }
    if (event.type === 'agent-preset/selected') {
      preset = event.data.agentPreset
      guard = false
    }
    if (event.type === 'turn/start') {
      if (turn) yield turn.finish()
      index++
      turn = onlyPlus && preset !== 'minimal-plus' ? undefined : newTurn(id,index,event.time,preset)
    }
    if (!turn) continue
    if (event.type === 'system/message') guard = JSON.stringify(event.data.message).includes('交付守卫')
    turn.observe(event,guard)
    if (event.type === 'turn/end') {
      yield turn.finish()
      turn = undefined
    }
  }
  if (turn) yield turn.finish()
}

function newTurn(id,index,start,preset) {
  const tracker = createEstimates({})
  const pending = new Map()
  const review = {renders:0,validations:0}
  let guardMessages = 0
  const models = new Set()
  const clock = startMonitor(start)
  let closing, last, guard, reason
  function observe(event,active) {
    const {type,time,data} = event
    guard = active
    clock.last = time
    if (type === 'request/header') {
      const config = data.header.config
      models.add([config.provider,config.model,config.reasoningEffort].join(':'))
    }
    if (type === 'user/message') {
      if (data.source.kind === 'focus-guard') guardMessages++
      const text = data.content.map(part => part.text ?? '').join('')
      if (data.source.kind === 'user') {
        tracker.reminder(clock,text)
        review.visual ||= visualRequest.test(text)
        review.document ||= documentRequest.test(text)
        review.detailedVisual ||= clock.detailed
      }
      if (data.source.kind === 'focus-guard' && /已多次生成预览|合并核对本版已有证据|收尾后未见新增证据/.test(text)) {
        closing ??= {output:clock.output,responses:clock.responses}
      }
    }
    if (type === 'step/start') {
      finishProgress(review,clock)
      finishProbeStep(review)
      recordEfficiency(clock,review)
      if (!review.closingActive && checkClosing(review,clock)) {
        review.closingActive = true
        review.closingOutput = clock.output
      }
      clock.stepStart = time
    }
    if (type === 'assistant/message') {
      observeResponse(clock,event)
      last = data.step
    }
    if (type === 'tool/call') {
      toolStarted(clock,time)
      let args = data.arguments
      if (typeof args === 'string') {
        try { args = JSON.parse(args) } catch { args = {} }
      }
      pending.set(data.callId,{name:data.name,arguments:args})
    }
    if (type === 'tool/result') {
      const exec = pending.get(data.message.toolCallId)
      if (!exec) throw new Error('工具事件无法配对')
      pending.delete(data.message.toolCallId)
      const script = scriptOf(exec)
      const output = data.message.content.map(part => part.text ?? '').join('\n')
      const outcome = classifyResult(data.message,output,script,script || exec.name === 'execute_sql')
      toolFinished(clock,outcome,time)
      const failed = outcome !== 'success' && outcome !== 'empty'
      const edit = isEdit(exec,script)
      const task = purpose(exec,script,edit)
      recordProgress(review,task,exec,script,output,failed,edit,outcome)
      trackExecution(review,exec,script,output,failed,undefined,time,task)
      if (review.document) documentStep(review,exec,script,output,failed)
    }
    if (type === 'turn/end') {
      clock.end = time
      reason = data.reason?.kind ?? data.reason
    }
    tracker.observe(clock,event)
  }
  function finish() {
    const report = snapshot(clock,review,clock.last)
    return {id,index,start,preset,guard,models:[...models],status:clock.outcome ?? (clock.end ? '已结束' : '未结束'),completed:reason==='completed',last,
      budget:report.generationBudget ?? null,reference:report.effectiveBudget, responses:report.responses,calls:report.calls,errors:report.errors,
      empty:report.empty,blocked:report.blocked,defect:report.defect,peak:report.peak,
      output:report.output,missing:report.missing,nonTool:report.nonTool,unpaired:pending.size,
      afterReminder:closing ? {responses:clock.responses-closing.responses,output:clock.output-closing.output} : null,
      overlaps:review.overlaps ?? 0,repeatProbes:review.repeatProbes ?? 0,repeatFailures:review.repeatFailures ?? 0,repeatPasses:review.repeatPasses ?? 0,
      pendingDefects:review.defects?.size ?? 0,inferredPhases:report.phases,guardMessages,replayedSignals:report.signals}
  }
  return {observe,finish}
}

export function summarize(rows,days,skipped) {
  const sum = field => rows.reduce((total,row)=>total+row[field],0)
  const count = predicate => rows.filter(predicate).length
  const top = [...rows].sort((left,right)=>right.output-left.output).slice(0,5)
  const active = rows.filter(row=>row.calls>=3)
  const average = key => Math.round(sumActive(key)/active.length)
  function sumActive(key) { return active.reduce((total,row)=>total+row[key],0) }
  return [
    `极简+ · 近 ${days} 天本机历史（按当前规则回放）`,
    `已结束 ${rows.length} 轮，正常结束 ${count(row=>row.completed)} 轮；跳过异常文件 ${skipped} 个。正常结束不等于验收通过。`,
    `模型响应 ${sum('responses')} 次，工具调用 ${sum('calls')} 次，非工具 ${sum('nonTool')} 秒。`,
    `日志中的守卫消息 ${sum('guardMessages')} 条（含初始指引）；回放诊断仅供分析，不计为实际提醒。`,
    `疑似跨工具重复探查 ${sum('overlaps')} 次；准备阶段输出 ${rows.reduce((total,row)=>total+(row.inferredPhases?.准备 ?? 0),0)} Token。`,
    `输出 ${sum('output')} Token，缺失 ${sum('missing')} 次，单次峰值 ≥2万的任务 ${count(row=>row.peak>=20000)} 轮。`,
    `有工具调用 ${count(row=>row.calls)} 轮，其中模型预算 ${count(row=>row.calls && row.budget)} 轮，其余使用参考值。`,
    `执行错误 ${sum('errors')}，无匹配 ${sum('empty')}，断言失败 ${sum('defect')}，策略拦截 ${sum('blocked')}。`,
    `疑似重复：探查 ${sum('repeatProbes')} 次，同因失败 ${sum('repeatFailures')} 次，核验通过 ${sum('repeatPasses')} 次。仍有缺陷信号 ${count(row=>row.pendingDefects)} 轮。内容完整性与人工验收未知。`,
    ...(active.length ? [`执行型（≥3 次调用）${active.length} 轮：平均响应 ${average('responses')} 次、工具 ${average('calls')} 次、输出 ${average('output')} Token、非工具 ${average('nonTool')} 秒。`] : []),
    ...top.map(row=>`${row.id.slice(8,16)} 第${row.index}轮：${row.output} Token，${row.calls} 次工具`),
  ].join('\n')
}

export function createReviewCommand(root = path.join(process.env.DSH_HOME || path.join(homedir(),'.dsh'),'sessions')) {
  const cache = new Map()
  async function handler({rawInput,signal}) {
    const input = String(rawInput ?? '').trim() || '7d'
    if (!/^(7|30)d$/.test(input)) return {kind:'error',text:'用法：/delivery-review [7d|30d]'}
    const days = parseInt(input,10)
    const since = Date.now()-days*86400000
    const rows = []
    let skipped = 0
    try {
      for (const project of await readdir(root,{withFileTypes:true})) {
        if (!project.isDirectory()) continue
        const folder = path.join(root,project.name)
        for (const session of await readdir(folder,{withFileTypes:true})) {
          signal?.throwIfAborted()
          if (!session.isDirectory() || !/^session-[a-f0-9-]{36}$/i.test(session.name)) continue
          const file = path.join(folder,session.name,'session.v4.jsonl.zstd')
          try {
            const info = await lstat(file)
            if (!info.isFile() || info.mtimeMs < since) continue
            if (info.size > 32*1024*1024) { skipped++; continue }
            const version = `${info.mtimeMs}:${info.size}`
            if (cache.get(file)?.version !== version) {
              const turns = [...replayTurns(await readFile(file,{signal}),true)].filter(row=>row.id === session.name && row.status !== '未结束')
              cache.delete(file)
              cache.set(file,{version,turns})
              if (cache.size > 1024) cache.delete(cache.keys().next().value)
            }
            for (const row of cache.get(file).turns) if (row.start >= since) rows.push(row)
          } catch { signal?.throwIfAborted(); skipped++ }
        }
      }
      return {kind:'success',text:summarize(rows,days,skipped)}
    } catch {
      return {kind:'error',text:signal?.aborted?'已取消历史分析':'无法读取本机 DSH 历史目录。'}
    }
  }
  return {name:'delivery-review',description:'按需汇总本机各项目极简+历史（7d 或 30d）',handler}
}

import { readFileSync } from 'node:fs'
import { events } from '../session-output.js'
import { createEstimates } from '../estimates.js'
import { observeResponse, snapshot, startMonitor, toolFinished, toolStarted } from '../monitor.js'
import { executionFailed, scriptOf } from '../execution.js'
import { isEdit } from '../workflow.js'
import { finishProgress, progressHint, purpose, recordProgress } from '../progress.js'

function replay(file) {
  const tracker = createEstimates({})
  const pending = new Map()
  const review = {}
  const signals = []
  const models = new Set()
  let clock, id, closing, last, guard = false
  for (const event of events(readFileSync(file))) {
    const {type,time,data} = event
    if (type === 'session') id = event.id
    if (type === 'turn/start') {
      if (clock) throw new Error('仅支持单轮对照日志，不能混合多个任务')
      clock = startMonitor(time)
    }
    if (!clock || clock.end != null) continue
    clock.last = time
    if (type === 'system/message') guard ||= JSON.stringify(data.message).includes('交付守卫')
    if (type === 'request/header') {
      const config = data.header.config
      models.add([config.provider,config.model,config.reasoningEffort].join(':'))
    }
    if (type === 'user/message') {
      const text = data.content.map(part => part.text ?? '').join('')
      if (data.source.kind === 'user') tracker.reminder(clock,text)
      if (data.source.kind === 'focus-guard' && /已多次生成预览|合并核对本版已有证据|收尾后未见新增证据/.test(text)) {
        closing ??= {output:clock.output,responses:clock.responses}
        review.closingActive = true
        review.closingOutput = clock.output
      }
    }
    if (type === 'step/start') {
      finishProgress(review,clock)
      review.stepTools = 0
      const hint = progressHint(review,clock)
      if (hint) signals.push([data.step,hint.slice(0,18)])
      clock.stepStart = time
    }
    if (type === 'assistant/message') {
      observeResponse(clock,event)
      last = data.step
    }
    if (type === 'tool/call') {
      toolStarted(clock,time)
      const args = typeof data.arguments === 'string' ? JSON.parse(data.arguments) : data.arguments
      pending.set(data.callId,{name:data.name,arguments:args})
    }
    if (type === 'tool/result') {
      const exec = pending.get(data.message.toolCallId)
      if (!exec) throw new Error('工具事件无法配对')
      pending.delete(data.message.toolCallId)
      const script = scriptOf(exec)
      const output = data.message.content.map(part => part.text ?? '').join('\n')
      const failed = executionFailed(data.message,output,script || exec.name === 'execute_sql')
      toolFinished(clock,failed,time)
      const edit = isEdit(exec,script)
      recordProgress(review,purpose(exec,script,edit),exec,script,output,failed,edit)
      review.stepTools = (review.stepTools ?? 0) + 1
    }
    if (type === 'turn/end') clock.end = time
    tracker.observe(clock,event)
  }
  const report = snapshot(clock,review,clock.last)
  return {id,guard,models:[...models],status:clock.outcome ?? (clock.end ? '已结束' : '未结束'),last,
    budget:report.generationBudget ?? null, responses:report.responses,calls:report.calls,errors:report.errors,
    output:report.output,missing:report.missing,nonTool:report.nonTool,unpaired:pending.size,
    afterReminder:closing ? {responses:clock.responses-closing.responses,output:clock.output-closing.output} : null,
    inferredPhases:report.phases,simulatedHints:signals}
}

if (!process.argv[2]) throw new Error('请提供单轮 session.v4.jsonl.zstd 路径')
for (const file of process.argv.slice(2)) console.log(JSON.stringify(replay(file)))

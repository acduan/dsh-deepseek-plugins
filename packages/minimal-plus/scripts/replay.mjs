import { readFileSync } from 'node:fs'
import { events } from '../session-output.js'
import { pluginVersion, protocol } from '../protocol.js'
import { classifyTurn, observeTime } from '../estimates.js'
import { observeResponse, snapshot, startMonitor, toolFinished, toolStarted } from '../monitor.js'
import { executionFailed, scriptOf } from '../execution.js'
import { createReview, finishProgress, recordProgress, setTask, verification } from '../progress.js'

function* turns(file) {
  let id, cwd, guard = false, batch, turn = 0, runtimeVersion = null, protocolMatch = null
  for (const event of events(readFileSync(file))) {
    if (event.type === 'session') id = event.id
    if (event.type === 'session') cwd = event.cwd
    if (event.type === 'turn/start') {
      if (batch) yield batch
      batch = {id,cwd,turn:++turn,guard,runtimeVersion,protocolMatch,rows:[]}
    }
    if (event.type === 'system/message') {
      const text = JSON.stringify(event.data.message)
      guard = text.includes('交付守卫')
      runtimeVersion = text.match(/交付守卫：[^。]+。〔极简\+ v([\d.]+)〕/)?.[1] ?? null
      protocolMatch = guard ? text.includes(JSON.stringify(protocol).slice(1,-1)) : null
      if (batch) Object.assign(batch,{guard,runtimeVersion,protocolMatch})
    }
    if (batch) batch.rows.push(event)
    if (event.type === 'turn/end' && batch) {
      yield batch
      batch = undefined
    }
  }
  if (batch) yield batch
}

function replay({id,cwd,turn,guard,runtimeVersion,protocolMatch,rows}) {
  const pending = new Map()
  const review = createReview()
  review.environment = cwd
  const signals = []
  const models = new Set()
  let clock, closing, last
  for (const event of rows) {
    const {type,time,data} = event
    if (type === 'turn/start') {
      clock = startMonitor(time)
    }
    if (!clock || clock.end != null) continue
    clock.last = time
    if (type === 'request/header') {
      const config = data.header.config
      models.add([config.provider,config.model,config.reasoningEffort].join(':'))
    }
    if (type === 'user/message') {
      const text = data.content.map(part => part.text ?? '').join('')
      if (data.source.kind === 'user') {
        setTask(review,text)
        classifyTurn(clock,text)
      }
      if (data.source.kind === 'focus-guard' && /逐项确认全部达标即交付|已多次生成预览|合并核对本版已有证据|收尾后未见新增证据/.test(text)) {
        closing ??= {output:clock.output,responses:clock.responses}
      }
    }
    if (type === 'step/start') {
      const hint = finishProgress(review,clock)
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
      const key = verification(exec)
      const failed = executionFailed(data.message,output,script || key || exec.name === 'execute_sql')
      toolFinished(clock,failed,time)
      recordProgress(review,exec,output,failed,key,time,clock)
    }
    observeTime(clock,event)
  }
  const report = snapshot(clock,review,clock.last)
  return {id,turn,guard,models:[...models],status:clock.outcome ?? (clock.end ? '已结束' : '未结束'),last,
    delivery:report.delivery,responses:report.responses,calls:report.calls,errors:report.errors,
    output:report.output,missing:report.missing,nonTool:report.nonTool,unpaired:pending.size,
    afterReminder:closing ? {responses:clock.responses-closing.responses,output:clock.output-closing.output} : null,
    elapsed:report.elapsed,tools:report.tools,modelSeconds:report.modelSeconds,peakResponse:report.peakResponse,
    runtimeVersion,replayVersion:pluginVersion,protocolMatch,revisions:report.revisions,firstArtifact:report.firstArtifact,
    initialTokens:report.initialTokens,revisionTokens:report.revisionTokens,
    trackedWrites:report.trackedWrites,unknownWrites:report.unknownWrites,evidenceCount:report.evidenceCount,
    fragments:report.fragments,observedWrites:null,
    auxiliaryWrites:report.auxiliaryWrites,previewChecks:report.previewChecks,firstVerified:report.firstVerified,
    firstCandidate:report.firstCandidate,repairs:report.repairs,refinements:report.refinements,executionChecks:report.executionChecks,artifactStates:report.artifactStates,
    auxiliaryErrors:report.auxiliaryErrors,unresolvedChecks:report.unresolvedChecks,
    inferredPhases:report.phases,simulatedHints:signals}
}

if (!process.argv[2]) throw new Error('请提供 session.v4.jsonl.zstd 路径')
for (const file of process.argv.slice(2)) {
  for (const turn of turns(file)) console.log(JSON.stringify(replay(turn)))
}

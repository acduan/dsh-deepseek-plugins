import assert from 'node:assert/strict'
import test from 'node:test'
import { capabilityHint, rememberCapabilities } from '../capabilities.js'
import { startMonitor, observeResponse, snapshot } from '../monitor.js'
import { newUsage, recordUsage } from '../tokens.js'

test('仅复用有成功证据的 Windows 文档工具，失败后失效', () => {
  const root = 'doc-check'
  rememberCapabilities(root,'$doc.SaveAs($pdf,17)','PDF_BYTES=4321',false,0)
  rememberCapabilities(root,'powershell -File render-pdf.ps1','RENDERED=page.png',false,0)
  assert.match(capabilityHint(root,'Word',1),/Office COM.*Windows PDF/)
  rememberCapabilities(root,'powershell -File render-pdf.ps1','',true,2)
  assert.doesNotMatch(capabilityHint(root,'Word',3),/Windows PDF/)
})

test('宿主总量优先，缓存及推理不重复相加，消息去重，缺总量标估算', () => {
  const counts = newUsage()
  const event = {seq:1,data:{usage:{inputTokens:15254,outputTokens:22024,totalTokens:45406,cacheReadTokens:8128,reasoningTokens:3000}}}
  recordUsage(counts,event)
  assert.equal(recordUsage(counts,event),false)
  assert.equal(counts.total,45406)
  assert.equal(counts.input,23382)
  recordUsage(counts,{seq:2,data:{usage:{inputTokens:10,outputTokens:20,cacheReadTokens:5,cacheWriteTokens:7}}})
  assert.equal(counts.total,45448)
  assert.equal(counts.derived,1)
  recordUsage(counts,{seq:3,data:{}})
  assert.equal(counts.missing,1)
})

test('高用量只记录实际输出及阶段，不生成阈值或模式', () => {
  const clock = startMonitor(0)
  function emit(command, outputTokens) {
    const content = command ? [{type:'tool-call',name:'pwsh',arguments:JSON.stringify({command})}] : []
    observeResponse(clock,{data:{message:{content},usage:{outputTokens}}})
    if (command) clock.calls++
  }
  emit('node --version',9000)
  emit('Set-Content app.html page',33000)
  emit('node audit.mjs',27000)
  emit('',6000)
  assert.deepEqual(clock.phases,{准备:9000,生成:33000,验证:27000,收尾:6000})
  const data = snapshot(clock)
  assert.equal(data.output,75000)
  assert.equal(data.budget,undefined)
  assert.equal(data.strategy,undefined)
  assert.deepEqual(data.signals,[])
})

test('缺失输出不计作零，后续有上报时合计注明缺失', () => {
  const clock = startMonitor(0)
  observeResponse(clock,{data:{usage:{inputTokens:100}}})
  assert.equal(snapshot(clock).missing,1)
  assert.equal(snapshot(clock).responses,1)
  observeResponse(clock,{data:{usage:{outputTokens:300}}})
  assert.equal(snapshot(clock).missing,1)
  assert.equal(snapshot(clock).phases.生成,300)
})

test('环境能力按工作区和用途隔离，失败与过期失效', () => {
  const root = 'test-workspace'
  rememberCapabilities(root,'node --version','v22.3.4',false,0)
  assert.match(capabilityHint(root,'HTML',1),/Node/)
  assert.equal(capabilityHint('other','HTML',1),'')
  assert.equal(capabilityHint(root,'Java',1),'')
  assert.equal(capabilityHint(root,'HTML',1800000),'')
  rememberCapabilities(root,'node --version','failed',true,2)
  assert.equal(capabilityHint(root,'HTML',3),'')
})

test('实时监护不重复计算同一消息的输出与阶段', () => {
  const clock = startMonitor(0)
  const event = {seq:7,data:{usage:{outputTokens:300}}}
  observeResponse(clock,event)
  observeResponse(clock,event)
  assert.equal(clock.responses,1)
  assert.equal(clock.output,300)
  assert.equal(clock.phases.生成,300)
})

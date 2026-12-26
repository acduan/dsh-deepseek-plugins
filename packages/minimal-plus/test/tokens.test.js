import assert from 'node:assert/strict'
import test from 'node:test'
import { capabilityHint, rememberCapabilities } from '../capabilities.js'
import { startMonitor, observeResponse } from '../monitor.js'
import { tokenReport, newUsage, recordUsage, usageReport } from '../tokens.js'
import { budgetOf, efficiencyHint } from '../efficiency.js'
import { createEstimates } from '../estimates.js'

test('宿主总量优先，缓存及推理不重复相加，消息去重，缺总量标估算', () => {
  const counts = newUsage()
  const event = {seq:1,data:{usage:{inputTokens:15254,outputTokens:22024,totalTokens:45406,cacheReadTokens:8128,reasoningTokens:3000}}}
  recordUsage(counts,event)
  assert.equal(recordUsage(counts,event),false)
  assert.equal(counts.total,45406)
  assert.equal(counts.input,23382)
  recordUsage(counts,{seq:2,data:{usage:{inputTokens:10,outputTokens:20,cacheReadTokens:5,cacheWriteTokens:7}}})
  assert.equal(counts.total,45448)
  assert.match(usageReport(counts),/1 次总量估算/)
  recordUsage(counts,{seq:3,data:{}})
  assert.equal(counts.missing,1)
})

test('按响应中的实际工具分配阶段，准备异常只报一次，预算误差用实际量作分母', () => {
  const clock = {...startMonitor(0),generationBudget:10000}
  function emit(command, outputTokens) {
    const content = command ? [{type:'tool-call',name:'pwsh',arguments:JSON.stringify({command})}] : []
    observeResponse(clock,{data:{message:{content},usage:{outputTokens}}})
    if (command) clock.calls++
  }
  emit('node --version',3000)
  assert.match(efficiencyHint(clock,{}),/准备阶段/)
  assert.equal(efficiencyHint(clock,{}),'')
  emit('Set-Content app.html page',11000)
  assert.match(efficiencyHint(clock,{}),/制作阶段/)
  emit('node audit.mjs',9000)
  assert.match(efficiencyHint(clock,{}),/验收投入/)
  emit('',2000)
  assert.deepEqual(clock.phases,{准备:3000,生成:11000,验证:9000,收尾:2000})
  clock.finished = true
  assert.match(tokenReport(clock),/预算使用 250%，绝对百分比误差 60%/)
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

test('同类有效样本至少三条才校准，保留声明，跨媒介和换模型不复用', async () => {
  const tracker = createEstimates({})
  function create(request='绘制 SVG') {
    const clock = {...startMonitor(0),selection:{model:'model-a'},calls:3}
    tracker.reminder(clock,request)
    return clock
  }
  for (const output of [90000,6000,12000,18000]) {
    const clock = create()
    assert.deepEqual(budgetOf(clock),{})
    if (output === 90000) clock.signals = new Set(['进展停滞'])
    clock.end = 2000
    clock.output = output
    tracker.observe(clock,{type:'turn/end'})
    await new Promise(resolve=>setImmediate(resolve))
  }
  const clock = create()
  assert.deepEqual(budgetOf(clock),{value:12000,source:'历史参考'})
  assert.doesNotMatch(clock.benchmark,/误差/)
  clock.generationBudget = 6000
  assert.equal(budgetOf(clock).value,6000)
  clock.generationBudget = 3000
  assert.deepEqual(budgetOf(clock),{value:12000,source:'历史校准'})
  assert.equal(clock.generationBudget,3000)
  clock.changedModel = true
  assert.equal(budgetOf(clock).value,3000)
  assert.deepEqual(budgetOf(create('生成 HTML')),{})
})

test('预算校准按模型和任务类型分组，排除漏报输出', async () => {
  const tracker = createEstimates({})
  for (const output of [1000,2000,9000,2000]) {
    const clock = {...startMonitor(0),selection:{model:'model-a'}}
    tracker.reminder(clock,'单文件 HTML')
    clock.generationBudget = 1000
    clock.estimate = {low:1,high:3}
    clock.output = output
    clock.usage.missing = Number(output === 9000)
    clock.end = 2000
    tracker.observe(clock,{type:'turn/end'})
  }
  await new Promise(resolve => setImmediate(resolve))
  assert.match(tracker.reminder({selection:{model:'model-a'}},'单文件 HTML'),/3 轮输出中位数 2000 Token.*33%/)
  assert.doesNotMatch(tracker.reminder({selection:{model:'model-b'}},'单文件 HTML'),/Token/)
})

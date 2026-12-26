import test from 'node:test'
import assert from 'node:assert/strict'
import { createEstimates, parseEstimate } from '../estimates.js'
import { budgetOf } from '../efficiency.js'
import { startMonitor } from '../monitor.js'

test('当前计划前缀、未声明回退、迟到的模型预算与纯问答隔离', () => {
  const tracker = createEstimates({})
  const clock = startMonitor(0)
  tracker.reminder(clock,'绘制 SVG')
  assert.equal(budgetOf(clock).value,undefined)
  clock.calls = 1
  assert.deepEqual(budgetOf(clock),{source:'规则参考',value:20000})
  tracker.observe(clock,{type:'assistant/message',data:{message:{content:'当前计划：约 3–5 分钟｜轻量模式｜生成预算 4000 Token｜必交项：SVG'}}})
  assert.deepEqual(budgetOf(clock),{source:'模型',value:4000})
  assert.deepEqual(clock.estimate,{low:180,high:300})
})

test('无预算样本能校准同类任务，不混入模型预算误差、停滞样本或不同媒介',async () => {
  const tracker = createEstimates({})
  const task = request => {
    const clock = {...startMonitor(0),selection:{model:'one'},calls:3}
    tracker.reminder(clock,request)
    return clock
  }
  for (const output of [3300,2600,2500,90000]) {
    const clock = task('绘制 SVG')
    clock.output = output
    clock.end = 5000
    if (output === 90000) clock.signals = new Set(['进展停滞'])
    tracker.observe(clock,{type:'turn/end'})
  }
  await new Promise(resolve=>setImmediate(resolve))
  const clock = task('绘制 SVG')
  assert.deepEqual(budgetOf(clock),{source:'历史参考',value:2600})
  assert.doesNotMatch(clock.benchmark,/误差/)
  assert.equal(budgetOf(task('生成 HTML')).source,'规则参考')
})

test('预算独立于估时，兼容实际模型的自然计划，忽略输入及历史样本', () => {
  for (const field of ['约 8,000 Token','约 8k tokens','约 0.8 万 Token','生成预算 ~8000 Token','输出约 8，000 Token','预算：8000 Token']) {
    const tracker = createEstimates({})
    const clock = {start:0}
    tracker.reminder(clock,'开发')
    const respond = content => tracker.observe(clock,{type:'assistant/message',data:{message:{content}}})
    respond('上次生成预算 500 Token')
    respond('预计 2–5 分钟｜输入约 32000 Token｜历史输出 900 Token')
    assert.equal(clock.generationBudget,undefined)
    respond(`预计 2–5 分钟｜标准模式｜${field}｜必交项：完成转换`)
    respond('预算 2000 Token')
    assert.equal(clock.generationBudget,8000)
    assert.equal(clock.strategy,'标准')
  }
})

test('五套表头时间线：只校正交付时间，不再按预算升级或催促', () => {
  const tracker = createEstimates({})
  const clock = {start:0}
  const step = seconds => tracker.reminder(clock,'',seconds * 1000)
  const respond = (seconds,content) => tracker.observe(clock,{type:'assistant/message',time:seconds * 1000,data:{message:{content}}})
  tracker.reminder(clock,'5种风格在同一html文件')
  respond(5,'预计 90–150 秒｜制作 70–120 秒 → 验证交付 20–30 秒')
  assert.equal(step(5),'')
  assert.equal(clock.strategy,undefined)
  assert.equal(step(90),'')
  assert.equal(step(138),'')
  respond(148,'总时长调整为 3–5 分钟：剩余四套')
  assert.equal(step(149),'')
  assert.equal(step(276),'')
  assert.equal(step(280),'')
  assert.equal(step(307),'')
  respond(322,'总时长调整为 6–8 分钟：剩余约 5–10 秒仅清理并交付。')
  assert.deepEqual(clock.revised,{low:327,high:332})
  assert.equal(clock.revisions,2)
  assert.equal(clock.estimate.high,150)
  assert.equal(clock.adjusted,true)
})

test('模型决定执行深度，长等待可轻量、短时高风险可深入', () => {
  for (const [range,mode,request] of [['15–20','轻量','导出数据'],['1–2','深入','生产库迁移'],['2–5','标准','开发功能']]) {
    const tracker = createEstimates({})
    const clock = {start:0}
    tracker.reminder(clock,request)
    const content = `预计 ${range} 分钟｜${mode}模式｜生成预算 1.2万 Token｜实施和核对`
    tracker.observe(clock,{type:'assistant/message',time:1000,data:{message:{content}}})
    assert.equal(clock.generationBudget,12000)
    assert.equal(clock.strategy,mode)
    assert.equal(tracker.reminder(clock,''),'')
  }
})

test('仅识别正文开头的有效估时区间', () => {
  assert.deepEqual(parseEstimate('预计：30 秒至 1 分钟'), {low:30,high:60})
  assert.deepEqual(parseEstimate('预计 0.5~1 小时'), {low:1800,high:3600})
  for (const content of ['说明：预计 1–2 秒','预计 5–3 分钟','预计 0–1 秒', [{type:'reasoning',text:'预计 1–2 秒'}]]) {
    assert.equal(parseEstimate(content), undefined)
  }
})

test('历史仅保存分类数字，排除取消与重复事件，重载后按类别校准', async () => {
  const saved = new Map()
  let dispose
  const ctx = {
    get: () => ({open:async () => ({table:() => ({entries:() => saved.entries(), put:(key,rows) => saved.set(key,rows)})})}),
    effect: register => { dispose = register() },
  }
  const tracker = createEstimates(ctx)
  for (const seconds of [10,20,100,200]) {
    const clock = {start:0}
    tracker.reminder(clock,'生成 Word')
    tracker.observe(clock,{type:'assistant/message',data:{message:{content:'预计 10–20 秒'}}})
    clock.end = seconds * 1000
    tracker.observe(clock,{type:'turn/end',data:{cancelled:seconds === 200}})
    tracker.observe(clock,{type:'turn/end'})
  }
  await dispose()
  assert.deepEqual(saved.get('document'), [[10,20,10],[10,20,20],[10,20,100]])
  const restored = createEstimates(ctx)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(restored.reminder({},'开发'), '')
  const clock = {}
  assert.equal(restored.reminder(clock,'生成 Word'),'')
  assert.match(restored.report(clock), /中位数 20 秒，估时命中 2\/3/)
  assert.equal(restored.reminder(clock,'生成 Word'), '')
  await dispose()
})

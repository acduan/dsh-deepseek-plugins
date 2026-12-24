import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../feedback.js'
import { createEstimates } from '../estimates.js'
import { monitorCommands, observeResponse, snapshot, startMonitor, toolStarted, toolFinished } from '../monitor.js'

test('并行工具只计墙钟时间，响应按对应步骤计速，轮次结束冻结', () => {
  const clock = startMonitor(1000)
  clock.stepStart = 2000
  clock.last = 4000
  observeResponse(clock,{data:{usage:{outputTokens:80}}})
  toolStarted(clock,4000)
  toolStarted(clock,5000)
  toolFinished(clock,true,7000)
  assert.equal(snapshot(clock,{},8000).tools,4)
  toolFinished(clock,false,9000)
  clock.end = 10000
  const data = snapshot(clock)
  assert.equal(data.elapsed,9)
  assert.equal(data.tools,5)
  assert.equal(data.nonTool,4)
  assert.equal(data.modelSeconds,2)
  assert.equal(data.peak,80)
  assert.equal(data.responses,1)
  assert.equal(data.rate,40)
  assert.equal(data.errors,1)
  assert.equal(clock.streak,0)
})

test('修订时间影响剩余预算，不改变初估', () => {
  const tracker = createEstimates({})
  const clock = startMonitor(0)
  tracker.reminder(clock,'开发')
  for (const content of ['预计 2–3 分钟','总时长调整为 4–5 分钟']) {
    tracker.observe(clock,{type:'assistant/message',time:10000,data:{message:{content}}})
  }
  const data = snapshot(clock,{},200000)
  assert.deepEqual(data.remaining,[40,100])
  assert.equal(data.initial.high,180)
  assert.equal(data.target.high,300)
})

test('本地监护仍报告连续失败和超时', () => {
  const clock = {...startMonitor(0), estimate:{low:120,high:180}}
  assert.equal(snapshot(clock,{},240000).risk,'超过初估')
  clock.streak = 2
  assert.equal(snapshot(clock,{},240000).risk,'连续失败')
})

test('会话各自取数，未授权及卸载后的面板不可读', async () => {
  let route
  const commands = new Map()
  const cleanups = []
  const scope = {
    effect: register => cleanups.push(register()),
    connection:{fetch:{register:config => {route = config}}},
    commands:{register:config => {commands.set(config.name,config.handler)}},
  }
  apply({inject: (_, register) => register(scope)})
  monitorCommands(scope,agent => ({calls:agent.calls}))
  assert.deepEqual([...commands.keys()], ['delivery-monitor'])
  const panel = commands.get('delivery-monitor')
  const first = panel({agent:{session:{},calls:1}}).text
  const second = panel({agent:{session:{},calls:2}}).text
  const fetchPanel = key => route.fetch(new Request('http://localhost/',{headers:{'x-monitor-key':key}}))
  assert.equal((await fetchPanel('')).status,404)
  assert.deepEqual(await (await fetchPanel(first)).json(),{calls:1})
  assert.deepEqual(await (await fetchPanel(second)).json(),{calls:2})
  for (const cleanup of cleanups) cleanup?.()
  assert.equal((await fetchPanel(first)).status,404)
})

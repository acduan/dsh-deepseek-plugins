import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyTurn, observeTime, parseEstimate } from '../estimates.js'

test('仅当前轮次保留用户任务类别与自愿估时，忽略预算和模式', () => {
  const clock = {start:0}
  classifyTurn(clock,'生成 Word')
  const content = '预计 2–5 分钟｜标准模式｜生成预算 1800 Token'
  observeTime(clock,{type:'assistant/message',data:{message:{content}}})
  assert.deepEqual(clock,{start:0,category:'document',estimate:{low:120,high:300}})
})

test('修订时优先按已用时间加剩余时间计算，不影响初估', () => {
  const clock = {start:0}
  const respond = (seconds,content) => observeTime(clock,{type:'assistant/message',time:seconds * 1000,data:{message:{content}}})
  respond(5,'预计 90–150 秒｜制作 70–120 秒 → 验证交付 20–30 秒')
  respond(148,'总时长调整为 3–5 分钟：剩余四套')
  assert.deepEqual(clock.revised,{low:180,high:300})
  respond(322,'总时长调整为 6–8 分钟：剩余约 5–10 秒仅清理并交付。')
  assert.deepEqual(clock.revised,{low:327,high:332})
  assert.equal(clock.estimate.high,150)
})

test('仅识别正文开头的有效估时区间', () => {
  assert.deepEqual(parseEstimate('预计：30 秒至 1 分钟'), {low:30,high:60})
  assert.deepEqual(parseEstimate('预计 0.5~1 小时'), {low:1800,high:3600})
  for (const content of ['说明：预计 1–2 秒','预计 5–3 分钟','预计 0–1 秒', [{type:'reasoning',text:'预计 1–2 秒'}]]) {
    assert.equal(parseEstimate(content), undefined)
  }
})

test('没有用户文本也能准确标记失败和取消，结束事件不会重复结算', () => {
  for (const [reason,outcome] of [['error','执行失败'],['cancelled','已停止'],['completed',undefined]]) {
    const clock = {start:0}
    observeTime(clock,{type:'turn/end',time:1000,data:{reason:{kind:reason}}})
    observeTime(clock,{type:'turn/end',time:2000,data:{error:true}})
    assert.equal(clock.end,1000)
    assert.equal(clock.outcome,outcome)
  }
})

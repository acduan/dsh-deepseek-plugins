import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import * as zlib from 'node:zlib'
import { sessionOutput } from '../session-output.js'
import { allocateOutput } from '../tokens.js'
import { startMonitor } from '../monitor.js'
import { progressHint } from '../progress.js'
import { responseReference } from '../efficiency.js'

test('响应参考随任务变化，只在超过参考且缺少进展时提示一次复盘',()=>{
  const clock = startMonitor(0)
  assert.equal(responseReference(clock),undefined)
  clock.calls = 5
  assert.equal(responseReference(clock),15)
  clock.strategy = '轻量'
  assert.equal(responseReference(clock),8)
  clock.responses = 8
  assert.equal(progressHint({idle:0},clock),'')
  assert.match(progressHint({idle:2},clock),/已响应 8 次/)
  assert.doesNotMatch(progressHint({idle:2},clock),/已响应/)
  clock.largeWork = true
  assert.equal(responseReference(clock),30)
  assert.equal(progressHint({idle:0,probeRounds:9},{...clock,implement:true}),'')
  assert.equal(progressHint({idle:10},{...clock,risky:true}),'')
})

test('识别提取、制作和跨格式核验脚本，整轮输出守恒', () => {
  const clock = startMonitor(0)
  const calls = ['Set-Content extract_logs.py raw','Set-Content app.js script','Set-Content verify_csv.py body','python check_api.py','node audit.mjs','pandoc data.docx -t plain','node --test']
  for (const command of calls) allocateOutput(clock,{content:[{type:'tool-call',name:'pwsh',arguments:{command}}]},50)
  assert.deepEqual(clock.phases,{准备:50,生成:50,验证:250,收尾:0})
})

test('按模式调节停滞提示，不因超预算放弃高风险和逐项核验', () => {
  for (const [strategy,idle] of [['轻量',2],['标准',3],['深入',5]]) {
    const clock = {...startMonitor(0),strategy}
    assert.equal(progressHint({idle:idle-1},clock),'')
    assert.match(progressHint({idle},clock),/未见新成果/)
    assert.equal(progressHint({idle},clock),'')
    clock.generationBudget = 100
    clock.output = 400
    assert.equal(progressHint({idle:10,detailedVisual:true},clock),'')
    assert.equal(progressHint({idle:10},{...clock,risky:true}),'')
  }
})

test('只读取指定会话可见答复，排除工具内容，拒绝路径、重名和错误头', {skip:!zlib.zstdCompressSync}, context => {
  const root = mkdtempSync(path.join(tmpdir(),'minimal-session-'))
  context.after(() => rmSync(root,{recursive:true,force:true}))
  const id = 'session-12345678-1234-1234-1234-123456789abc'
  const create = (folder,header) => {
    const dir = path.join(root,folder,id)
    mkdirSync(dir,{recursive:true})
    const rows = [{type:'session',id:header},{type:'tool/result',data:{text:'ignored'}},
      {type:'assistant/message',data:{message:{content:[{type:'text',text:'progress'},{type:'tool-call'}]}}},
      {type:'assistant/message',data:{message:{content:[{type:'reasoning',text:'ignored'},{type:'text',text:'final'}]}}}]
    writeFileSync(path.join(dir,'session.v4.jsonl.zstd'),Buffer.concat(rows.map(row => zlib.zstdCompressSync(Buffer.from(JSON.stringify(row)+'\n')))))
  }
  assert.throws(() => sessionOutput('../other',root),/格式/)
  create('one','other')
  assert.throws(() => sessionOutput(id,root),/不匹配/)
  create('one',id)
  assert.equal(sessionOutput(id,root),'final')
  create('two',id)
  assert.throws(() => sessionOutput(id,root),/唯一/)
})

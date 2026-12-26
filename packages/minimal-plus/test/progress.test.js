import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import * as zlib from 'node:zlib'
import { sessionOutput } from '../session-output.js'
import { allocateOutput } from '../tokens.js'
import { startMonitor } from '../monitor.js'
import { finishProgress, progressHint, purpose, recordProgress } from '../progress.js'
import { trackExecution } from '../workflow.js'
import { budgetOf, recordEfficiency } from '../efficiency.js'
import { guidance } from '../protocol.js'
import { capabilityHint, rememberCapabilities } from '../capabilities.js'

test('文件数量不触发流程模板，未发生的环境错误不预先提醒', () => {
  assert.equal(guidance('创建 sum.cjs 并执行 node --test'),'')
  assert.equal(guidance('创建 a.csv、check.js、verify.js，按顺序修正数据'),'')
  assert.equal(guidance('运行 node 并报告各次实际退出状态。'),'')
})

test('跨工具同内容读取静默诊断，写入使旧观察失效', () => {
  const review = {}
  const clock = startMonitor(0)
  function run(name,command,output) {
    const exec = {name,arguments:command ? {command} : {file_path:'main.js'}}
    const edit = name === 'edit'
    recordProgress(review,purpose(exec,command,edit),exec,command,output,false,edit,'success')
    clock.responses++
    finishProgress(review,clock)
    return progressHint(review,clock)
  }
  run('read','','source')
  run('edit','','saved')
  assert.equal(run('pwsh','cat main.js','source'),'')
  assert.equal(run('read','','changed'),'')
  assert.equal(clock.signals.has('跨工具探查'),false)
  assert.equal(run('pwsh','cat main.js','changed'),'')
  assert.ok(clock.signals.has('跨工具探查'))
  assert.equal(run('read','','changed'),'')
})

test('仅缓存已成功恢复的 Node 启动问题，环境切换后作废', () => {
  const root = 'node-test-workspace'
  rememberCapabilities(root,'node --test a.cjs','spawn EPERM',true,0)
  assert.equal(capabilityHint(root,'node:test',1),'')
  rememberCapabilities(root,'node --test --test-isolation=none a.cjs','# pass 2\n# fail 0',false,2)
  assert.match(capabilityHint(root,'node:test',3),/隔离/)
  assert.equal(capabilityHint('another','node:test',3),'')
  rememberCapabilities(root,'nvm use 22','',false,4)
  assert.equal(capabilityHint(root,'node:test',5),'')
})

test('预算低估时以同模型历史中位数校准，有效进展不触发预算催促', () => {
  const clock = {...startMonitor(0),calls:5,generationBudget:3000,historyBudget:48000,output:52000}
  assert.deepEqual(budgetOf(clock),{value:48000,source:'历史校准'})
  recordEfficiency(clock,{idle:0})
  assert.equal(clock.signals.size,0)
  clock.changedModel = true
  assert.equal(budgetOf(clock).value,3000)
})

test('同一文件不同检查的通过结果不能覆盖失败，重试成功才清除', () => {
  const review = {validations:0}
  function execute(command,failed) {
    const exec = {name:'pwsh',arguments:{command}}
    const task = purpose(exec,command,false)
    const output = failed ? 'AssertionError: missing' : '1 passed'
    recordProgress(review,task,exec,command,output,failed,false,failed ? 'defect' : 'success')
    trackExecution(review,exec,command,output,failed,command,1,task)
  }
  execute('python check.py one.csv',true)
  execute('python check.py one.csv',true)
  execute('python verify.py one.csv',false)
  assert.equal(review.repeatFailures,1)
  assert.equal(review.failedCheck,true)
  assert.equal(review.defects.size,1)
  execute('python check.py one.csv',false)
  assert.equal(review.failedCheck,false)
  assert.equal(review.defects.size,0)
  execute('python check.py one.csv',false)
  assert.equal(review.repeatPasses,1)
  const edit = {name:'edit',arguments:{file_path:'one.csv'}}
  recordProgress(review,purpose(edit,'',true),edit,'','partial write',true,true,'error')
  assert.equal(review.passes.size,0)
  assert.equal(review.hasEvidence,false)
})

test('识别提取、制作和跨格式核验脚本，整轮输出守恒', () => {
  const clock = startMonitor(0)
  const calls = ['Set-Content extract_logs.py raw','Set-Content app.js script','Set-Content verify_csv.py body','python check_api.py','node audit.mjs','pandoc data.docx -t plain','node --test']
  for (const command of calls) allocateOutput(clock,{content:[{type:'tool-call',name:'pwsh',arguments:{command}}]},50)
  assert.deepEqual(clock.phases,{准备:50,生成:50,验证:250,收尾:0})
})

test('停滞信号独立于提醒，按模式过滤样本，不误判高风险任务', () => {
  for (const [strategy,threshold] of [['轻量',3],['标准',5],['深入',8]]) {
    const clock = {...startMonitor(0),strategy,responses:1}
    const review = {idle:threshold-2,stepTools:1,closingActive:true}
    finishProgress(review,clock)
    assert.ok(clock.signals.has('收尾停滞'))
    assert.equal(clock.signals.has('进展停滞'),false)
    clock.responses++
    finishProgress(review,clock)
    assert.ok(clock.signals.has('进展停滞'))
    assert.equal(progressHint(review,clock),'')
    const risky = {...startMonitor(0),responses:1,risky:true}
    finishProgress({idle:10,stepTools:1},risky)
    assert.equal(risky.signals.size,0)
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

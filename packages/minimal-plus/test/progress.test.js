import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import * as zlib from 'node:zlib'
import { sessionOutput } from '../session-output.js'
import { allocateOutput } from '../tokens.js'
import { startMonitor } from '../monitor.js'
import { createReview, finishProgress, recordProgress, setTask, verification } from '../progress.js'

test('识别提取、制作和跨格式核验脚本，整轮输出守恒', () => {
  const clock = startMonitor(0)
  const calls = ['Set-Content extract_logs.py raw','Set-Content app.js script','Set-Content verify_csv.py body','python check_api.py','node audit.mjs','pandoc data.docx -t plain','node --test']
  for (const command of calls) allocateOutput(clock,{content:[{type:'tool-call',name:'pwsh',arguments:{command}}]},50)
  assert.deepEqual(clock.phases,{准备:50,生成:50,验证:250,收尾:0})
})

test('仅重复结果构成停滞，不按输出量、等待时长或工具次数提示', () => {
  const review = createReview(1)
  const clock = startMonitor(0)
  const run = (command,output,env) => {
    const exec = {name:'pwsh',arguments:{command,env}}
    recordProgress(review,exec,output,false,verification(exec),Date.now())
  }
  for (let pass=1;pass<=10;pass++) {
    clock.output += 80000
    run('npm test',`${pass} passed`)
    assert.equal(finishProgress(review,clock),'')
  }
  run('npm test','10 passed',{MODE:'other'})
  assert.equal(finishProgress(review,clock),'')
  run('npm test','10 passed')
  run('npm test -- other','10 passed')
  assert.equal(finishProgress(review,clock),'')
  assert.equal(review.idle,0)
  run('npm test','10 passed')
  assert.match(finishProgress(review,clock),/全部达标即交付/)
  assert.equal(finishProgress(review,clock),'')
})

test('同一探查仅改工具说明时复用证据，不跨执行目录', () => {
  const review = createReview(1)
  const probe = (description,cwd) => {
    recordProgress(review,{name:'pwsh',arguments:{command:'Get-ChildItem -File',description,cwd}},'a.txt',false,undefined,10)
    return finishProgress(review)
  }
  assert.equal(probe('检查输入','src'),'')
  assert.equal(probe('检查输出','out'),'')
  assert.match(probe('重新检查输入','src'),/同一探查/)
})

test('读文件可复用同一目标的等价命令，编辑其他文件只保留独立读取证据', () => {
  const review = createReview(1)
  const read = command => {
    recordProgress(review,{name:'pwsh',arguments:{command}},'private text',false,undefined,1)
    return finishProgress(review)
  }
  assert.equal(read('Get-Content -Raw -LiteralPath "./a.txt"'),'')
  assert.equal(read('cat b.txt'),'')
  recordProgress(review,{name:'edit',arguments:{file_path:'a.txt'}},'',false,undefined,2)
  finishProgress(review)
  assert.equal(read('cat a.txt'),'')
  assert.match(read('Get-Content "./b.txt"'),/同一探查/)
  assert.doesNotMatch(JSON.stringify([...review.seen]),/private text|a\.txt|b\.txt/)
})

test('工作目录变化、范围不明的写入和不同验证条件不复用旧结论', () => {
  for (const change of ['Set-Location sub','Set-Content changed.txt new','$env:MODE="prod"']) {
    const review = createReview(1)
    for (const command of ['cat local.txt',change,'cat local.txt']) {
      recordProgress(review,{name:'pwsh',arguments:{command}},'same',false,undefined,1)
      assert.equal(finishProgress(review),'')
    }
  }
})

test('等价测试命令忽略运行耗时，不混用断言、测试范围和环境', () => {
  const review = createReview(1)
  const run = (command,name,ms,env) => {
    const exec = {name:'pwsh',arguments:{command,env}}
    recordProgress(review,exec,`✔ ${name} (${ms}ms)\nℹ pass 1\nℹ duration_ms ${ms}`,false,verification(exec),1)
    return finishProgress(review)
  }
  assert.equal(run('npm test','first',10),'')
  assert.equal(run('npm test','second',11),'')
  assert.equal(run('npm test -- api','second',10),'')
  assert.equal(run('npm test','second',10,{MODE:'integration'}),'')
  assert.match(run('npm run test','second',50),/重复成功/)
})

test('核验器无法启动时建议现有替代方法，失败记录保留，断言失败不降级', () => {
  const exec = {name:'pwsh',arguments:{command:'node --test'}}
  const review = createReview(1)
  const run = text => {
    recordProgress(review,exec,text,true,verification(exec),1)
    return finishProgress(review)
  }
  assert.equal(run('AssertionError: unexpected spawn EPERM'),'')
  assert.match(run('Error: spawn node EPERM'),/现有可行方法/)
  assert.equal(review.defects.size,1)
  assert.equal(review.fallbacks,1)
  assert.ok(!review.closingActive)
})

test('浏览器权限失败仅提示一次，不把一般断言、等待或同批成功误判为权限失败', () => {
  const denied = 'crashpad_client_win.cc:431] OpenProcess: 拒绝访问。 (0x5)'
  for (const request of ['设计海报 poster.svg','开发前端页面']) {
    const review = createReview(1)
    setTask(review,request)
    const capture = output => recordProgress(review,{name:'pwsh',arguments:{command:'chrome --headless --screenshot=preview.png'}},output,false,undefined,20)
    capture('Timed out waiting for DevTools port')
    assert.equal(finishProgress(review),'')
    capture(denied)
    capture('18024 bytes written to file preview.png')
    assert.equal(finishProgress(review),'')
    capture(denied)
    assert.match(finishProgress(review),/不要反复更换启动参数.*不得宣称验收通过/)
    capture('spawn chrome.exe EPERM')
    assert.equal(finishProgress(review),'')
    assert.equal(review.fallbacks,1)
    assert.ok(!review.closingActive)
  }
})

test('明确要求重复检查和高风险任务不催交付；观察模式与已结束轮次静默', () => {
  for (const task of ['逐项核验','稳定性复测','生产环境','数据迁移','观察模式','结束']) {
    const review = createReview(1)
    setTask(review,task)
    const clock = startMonitor(0)
    if (task === '结束') clock.end = 1
    for (let round=0;round<4;round++) {
      recordProgress(review,{name:'pwsh',arguments:{command:'npm test'}},'2 passed',false,'test',1)
      assert.equal(finishProgress(review,clock,task !== '观察模式'),'')
    }
    assert.equal(review.signals.size,0)
    assert.ok(!review.closingActive)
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

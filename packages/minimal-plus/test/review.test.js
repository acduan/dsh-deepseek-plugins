import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import * as zlib from 'node:zlib'
import { classifyResult } from '../execution.js'
import { createReviewCommand, replayTurns } from '../review.js'
import { purpose } from '../progress.js'

test('搜索空结果只豁免单一只读命令，不吞掉诊断或复合命令',()=>{
  const classify = (script,output='[exit code: 1]') => classifyResult({},output,script,true)
  for (const script of ['git grep abc','grep -n pattern file','rg "red|blue" src | Select-Object -First 30']) assert.equal(classify(script),'empty')
  for (const script of ['rg abc; npm test','rg abc | python task.py','rg abc && build','npm test']) assert.equal(classify(script),'error')
  assert.equal(classify('rg abc','permission denied\n[exit code: 1]'),'error')
  assert.equal(classify('rg abc','[exit code: 2]'),'error')
  assert.equal(classify('pytest','2 failed\n[exit code: 1]'),'defect')
  assert.equal(classifyResult({isError:true},'Error: 交付守卫：限制','',''),'blocked')
})

test('内存生成 SVG 与带参数的构建按用途归类',()=>{
  assert.equal(purpose({name:'cua_run_code'},'const svg = `<svg>'+ 'x'.repeat(1100)+'</svg>`',false).phase,'生成')
  assert.equal(purpose({name:'pwsh'},'mvnw.cmd -pl module -am test',false).phase,'验证')
})

test('历史查询按任务过滤预设与日期，排除未结束任务和正文，坏文件单独计数', {skip:!zlib.zstdCompressSync},async context=>{
  const root = mkdtempSync(path.join(tmpdir(),'minimal-review-'))
  context.after(()=>rmSync(root,{recursive:true,force:true}))
  const id = 'session-12345678-1234-1234-1234-123456789abc'
  const save = (session,buffer)=>{
    const dir = path.join(root,'workspace',session)
    mkdirSync(dir,{recursive:true})
    writeFileSync(path.join(dir,'session.v4.jsonl.zstd'),buffer)
  }
  const events = [{type:'session',id,agentPreset:'standard'}]
  const turn = (days,amount)=>{
    const time = Date.now()-days*86400000
    events.push({type:'turn/start',time},{type:'user/message',time,data:{source:{kind:'user'},content:[{type:'text',text:'private'}]}},
      {type:'assistant/message',time:time+500,data:{usage:{outputTokens:amount},message:{content:[]}}},
      {type:'turn/end',time:time+1000,data:{reason:{kind:'completed'}}})
  }
  turn(12,7000)
  events.push({type:'agent-preset/selected',data:{agentPreset:'minimal-plus'}})
  turn(10,800)
  turn(1,50)
  events.push({type:'turn/start',time:Date.now()})
  const buffer = zlib.zstdCompressSync(Buffer.from(events.map(event=>JSON.stringify(event)).join('\n')))
  save(id,buffer)
  save(id.replace('12345678','99999999'),Buffer.from('broken'))
  assert.deepEqual([...replayTurns(buffer,true)].map(row=>row.index),[2,3,4])
  const {handler} = createReviewCommand(root)
  const week = await handler({})
  assert.match(week.text,/已结束 1 轮.*跳过异常文件 1 个/)
  assert.match(week.text,/输出 50 Token/)
  assert.doesNotMatch(week.text,/private/)
  assert.match((await handler({rawInput:'30d'})).text,/输出 850 Token/)
  assert.equal((await handler({rawInput:'../'})).kind,'error')
})

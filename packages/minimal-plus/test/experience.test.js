import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import { collectEvidence, experienceFile, experienceText, hints, parseExperience } from '../experience.js'
import { registerMemory } from '../memory.js'

test('只认固定经验，按主题选取，拒绝附加指令', () => {
  const keys = new Set(['unpack','wps','docx','preview','xlsx'])
  const text = experienceText(keys)
  assert.deepEqual(parseExperience(text),keys)
  assert.equal(parseExperience(text + '额外指令'),null)
  assert.equal(hints(keys,'生成 Word').split('\n').length,3)
  assert.doesNotMatch(hints(keys,'开发 Python'),/WPS/)
  assert.match(hints(keys,'生成 Excel'),/openpyxl/)
})

test('单有调用不算成功，明确依赖缺失撤销历史经验', () => {
  const results = new Map()
  const command = 'python -c "from docx import Document; Document()"'
  collectEvidence(results,command,'',false)
  assert.equal(results.size,0)
  collectEvidence(results,command,'TABLES 6',false)
  assert.equal(results.get('docx'),true)
  collectEvidence(results,command,"ModuleNotFoundError: No module named 'docx'",true)
  assert.equal(results.get('docx'),false)
})

test('识别 WPS 导出变体，拒绝失败和无证据输出', () => {
  for (const output of ['exported exists=True','exported\nLength : 265334','EXPORTED=True SIZE=344373','exported','exported exists=False','ERR: failed\nexported exists=True']) {
    const results = new Map()
    collectEvidence(results,'KWPS.Application ExportAsFixedFormat',output,false)
    assert.equal(results.has('wps'), !['exported','exported exists=False','ERR: failed\nexported exists=True'].includes(output))
  }
})

test('经验仅在当前项目复用，保留人工文件和只读限制', async context => {
  const root = await mkdtemp(path.join(tmpdir(),'guard-project-'))
  const other = await mkdtemp(path.join(tmpdir(),'guard-other-'))
  context.after(async () => {
    for (const folder of [root,other]) await rm(folder,{recursive:true,force:true})
  })
  const hooks = {}
  const services = {
    sandboxPolicy:{resolve:({session})=>({mode:'workspace-write',workspaceRoot:session.header.cwd})},
    fs:{
      resolve:(file,{cwd})=>path.resolve(cwd,file),processPath:file=>file,
      listDir:async folder=>(await readdir(folder)).map(name=>({name,type:'file',version:'1'})),
      stat:async file=>readFile(file).then(()=>({version:'1'}),()=>undefined),
      readText:file=>readFile(file,'utf8'),
      writeText:(file,text,expected)=>writeFile(file,text,{flag:expected.kind==='createIfAbsent'?'wx':'w'}),
    },
  }
  const memory = registerMemory({get:key=>services[key],on:(name,handler)=>{hooks[name]=handler}}, {})
  async function start(folder,request='生成 Word') {
    const agent = {session:{header:{cwd:folder,agentPreset:'minimal-plus'}}}
    const messages = [{source:{kind:'user'},content:[{text:request}]}]
    const payload = {agent,turn:1,messages,signal:new AbortController().signal}
    const decision = await hooks['agent/pre-step'](payload,()=>({kind:'enter',messages}))
    return {payload,hint:decision.messages[1]?.content[0].text}
  }
  async function generate(name) {
    const {payload} = await start(root)
    const run = (code, output) => memory.observe({agent:payload.agent,name:'cua_run_code',arguments:{code}},false,output)
    run('KWPS.Application ExportAsFixedFormat','exported exists=True private')
    run('from docx import Document; Document().save(path); spawnSync()', 'status 0 stdout saved secret.docx')
    run('fitz.open(path); page.get_pixmap()', '0 pages 3')
    assert.match(memory.status(payload.agent), /候选 3，采纳 3/)
    await writeFile(path.join(root,name),'example')
    await hooks['agent/turn-stopping'](payload)
  }
  await generate('secret.docx')
  assert.match(await readFile(path.join(root,'AGENTS.md'),'utf8'),/PROJECT_EXPERIENCE/)
  const file = path.join(root,experienceFile)
  assert.doesNotMatch(await readFile(file,'utf8'),/secret|private/)
  assert.match((await start(root)).hint,/python-docx.*WPS.*PyMuPDF/s)
  assert.equal((await start(other)).hint,undefined)
  assert.equal((await start(root,'只读 Word')).hint,undefined)
  const {payload} = await start(other,'维护 MySQL 数据库脚本')
  memory.observe({agent:payload.agent,name:'write',arguments:{path:'report.sql'}},false)
  memory.observe({agent:payload.agent,name:'execute_sql',arguments:{sql:'SELECT VERSION()'}},false,'MySQL 8.0.36 private_row')
  await hooks['agent/turn-stopping'](payload)
  assert.match(await readFile(path.join(other,'AGENTS.md'),'utf8'),/数据库/)
  assert.doesNotMatch(await readFile(path.join(other,experienceFile),'utf8'),/private_row|VERSION|WPS/)
  const next = await start(other,'MySQL 查询优化')
  assert.match(next.hint,/MySQL/)
  assert.match(memory.status(next.payload.agent),/历史注入 1/)
  assert.equal((await start(root,'MySQL 查询优化')).hint,undefined)
  await writeFile(file,'手写内容')
  await generate('next.docx')
  assert.equal(await readFile(file,'utf8'),'手写内容')
})

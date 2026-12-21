import test from 'node:test'
import assert from 'node:assert/strict'
import { registerMemory, updateBlock } from '../memory.js'

test('保留人工区、换行风格和外部内容，重复运行不重写', () => {
  const text = '人工约定\r\n保留所有日期\r\n'
  const generated = updateBlock(text, ['Maven'], new Map([['mvn test', true]])) + '尾部说明'
  assert.ok(generated.startsWith(text))
  assert.equal(updateBlock(generated, ['Maven'], new Map()), generated)
  assert.match(generated, /`mvn test`/)
  const changed = updateBlock(generated, ['Maven'], new Map([['mvn test', false]]))
  assert.doesNotMatch(changed, /mvn test/)
  assert.ok(changed.endsWith('尾部说明'))
  assert.doesNotMatch(updateBlock(generated, ['Node.js'], new Map()), /mvn test/)
})

test('缺失或重复标记时不覆盖；不写入任意命令', () => {
  const text = updateBlock('', ['Node.js'], new Map([['npm test --custom',true]]))
  assert.doesNotMatch(text,/custom/)
  assert.equal(updateBlock(text + text, [], new Map()), null)
  assert.equal(updateBlock('<!-- delivery-guard:begin -->', [], new Map()), null)
})

async function turn({ mode='minimal-plus', sandbox='workspace-write', file='src/index.js', prompt='开发功能', failed=false, config={}, snapshots }={}) {
  const hooks = {}
  const writes = []
  const root = process.cwd()
  const agent = {session:{header:{cwd:root}}}
  const services = {
    agentPresets:{},
    sessionProjections:{stateOf:(session,key)=>key === 'agentPreset' ? mode : undefined},
    sandboxPolicy:{ resolve:()=>({mode:sandbox,workspaceRoot:root}) },
    fs:{
      resolve: file => file,
      processPath: () => `${root}/AGENTS.md`,
      listDir: () => snapshots ? snapshots.shift() : [{name:'package.json',type:'file'}],
      stat: () => undefined,
      writeText: (...args) => writes.push(args),
    },
  }
  const memory = registerMemory({get:key=>services[key], on:(name,handler)=>{hooks[name]=handler}},config)
  const call = {agent, turn:1, signal:new AbortController().signal, messages:[{source:{kind:'user'},content:[{text:prompt}]}]}
  await hooks['agent/pre-step']?.(call, () => ({kind:'enter'}))
  memory.observe({agent,name:'write',arguments:{file_path:file}},failed)
  memory.observe({agent,name:'pwsh',arguments:{command:snapshots ? 'python generate.py' : 'npm test'}},failed)
  await hooks['agent/turn-stopping']?.(call)
  return writes
}

test('无项目清单时识别脚本新增或更新的 Word，不保存文件名', async () => {
  const entry = {name:'内部资料.docx',type:'file',version:'new'}
  for (const before of [[], [{...entry,version:'old'}]]) {
    const writes = await turn({prompt:'整理成 Word',file:entry.name,snapshots:[before,[entry]]})
    assert.equal(writes.length,1)
    assert.match(writes[0][1], /Word 文档/)
    assert.doesNotMatch(writes[0][1], /内部资料/)
    assert.equal(updateBlock(writes[0][1], [], new Map(), ['Word']), writes[0][1])
  }
})

test('文档未变、临时文件、限定输出、只读和失败不写入', async () => {
  const entry = {name:'正文.docx',type:'file',version:'v1'}
  for (const options of [{snapshots:[[entry],[entry]]},{snapshots:[[],[{...entry,name:'~$正文.docx'}]]},
    {prompt:'只输出 Word'},{sandbox:'read-only'},{failed:true},{mode:'standard'}]) {
    assert.deepEqual(await turn({prompt:'生成 Word',file:entry.name,snapshots:[[],[entry]],...options}),[])
  }
})

test('独立开发文件不要求存在包清单，不记录文件名', async () => {
  for (const [file,label] of [['app.java','Java'],['看板.html','前端'],['query.sql','数据库'],['data.cpt','报表'],['detail.jrxml','报表']]) {
    const writes = await turn({file,prompt:'开发',snapshots:[[]]})
    assert.equal(writes.length,1)
    assert.ok(writes[0][1].includes(label))
    assert.ok(!writes[0][1].includes(file))
  }
})

test('开发轮次结束自动创建，沿用沙箱策略', async () => {
  const writes = await turn()
  assert.equal(writes.length,1)
  assert.match(writes[0][1], /npm test/)
  assert.equal(writes[0][2].kind,'createIfAbsent')
  assert.equal(writes[0][4].mode,'workspace-write')
})

test('不在聊天、只读、观察、关闭、限定写入以及未成功开发时建档', async () => {
  for (const options of [{mode:'standard'},{mode:'chat'},{sandbox:'read-only'},{config:{enforce:false}},{config:{autoMemory:false}},
    {prompt:'只修改 index.js'},{file:'report.docx'},{file:'../other.js'},{failed:true}]) {
    assert.deepEqual(await turn(options),[])
  }
})

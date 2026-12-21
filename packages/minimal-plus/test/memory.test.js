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

async function turn({ mode='minimal-plus', sandbox='workspace-write', file='src/index.js', prompt='开发功能', failed=false, config={} }={}) {
  const hooks = {}
  const writes = []
  const root = process.cwd()
  const agent = {session:{header:{agentPreset:mode, cwd:root}}}
  const services = {
    sandboxPolicy:{ resolve:()=>({mode:sandbox,workspaceRoot:root}) },
    fs:{
      resolve: file => file,
      processPath: () => `${root}/AGENTS.md`,
      listDir: () => [{name:'package.json',type:'file'}],
      stat: () => undefined,
      writeText: (...args) => writes.push(args),
    },
  }
  const memory = registerMemory({get:key=>services[key], on:(name,handler)=>{hooks[name]=handler}},config)
  const call = {agent, turn:1, signal:new AbortController().signal, messages:[{source:{kind:'user'},content:[{text:prompt}]}]}
  await hooks['agent/pre-step']?.(call, () => ({kind:'enter'}))
  memory.observe({agent,name:'write',arguments:{file_path:file}},failed)
  memory.observe({agent,name:'pwsh',arguments:{command:'npm test'}},false)
  await hooks['agent/turn-stopping']?.(call)
  return writes
}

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

import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { apply } from '../init.js'

function harness({existing,mode='workspace-write',fs=true,cwd=path.resolve('my project'),answers=[]} = {}) {
  const messages = []
  const questions = []
  const writes = []
  const hooks = {}
  const state = {text:'目录 lib/\r\n命令 yarn\r\n人工备注\r\n',version:{mtime:1},cwd,mode}
  const agent = {session:{header:{cwd:path.resolve('other')}},followup:message=>messages.push(message)}
  const controller = new AbortController()
  const services = {
    workingDirectory:{get:session=>{assert.equal(session,agent.session);return state.cwd}},
    sandboxPolicy:{resolve:({session})=>{assert.equal(session,agent.session);return {mode:state.mode}}},
    userQuestions:{ask:async request=>{
      assert.equal(request.agent,agent)
      assert.equal(request.questions.length,1)
      const [question] = request.questions
      questions.push(question)
      const answer = answers.shift()
      if (typeof answer === 'function') answer(state)
      return {answers:[{id:question.id,selected:typeof answer==='string' ? [answer] : [],...typeof answer==='object' ? answer : {}}]}
    }},
    fs:fs && {
      resolve:async (file,options)=>{
        assert.equal(file,'AGENTS.md')
        assert.equal(options.cwd,state.cwd)
        assert.equal(options.signal,controller.signal)
        return {file}
      },
      stat:async target=>{assert.equal(target.file,'AGENTS.md');return existing && {...existing,version:{...state.version}}},
      readText:async ()=>state.text,
      writeText:async (target,text,expected,signal,policy)=>{
        assert.deepEqual(expected,{kind:'replaceIfVersion',version:{mtime:1}})
        assert.equal(target.file,'AGENTS.md')
        assert.equal(policy.mode,'workspace-write')
        assert.equal(signal,controller.signal)
        writes.push(text)
      },
    },
  }
  let command,tool
  const scope = {
    effect:fn=>fn(),commands:{register:entry=>{command=entry}},
    tools:{register:entry=>{tool=entry;return ()=>{tool=undefined}}},
  }
  apply({get:key=>services[key],on:(event,fn)=>{hooks[event]=fn},inject:(_,register)=>register(scope)})
  const invoke = rawInput=>command.handler({agent,rawInput,signal:controller.signal})
  const start = async ()=>{
    assert.equal((await invoke()).kind,'success')
    await hooks['agent/pre-step']({agent,messages,turn:1},()=>({kind:'enter'}))
  }
  const propose = changes=>tool.execute({changes},{agent,signal:controller.signal})
  const shell = command=>hooks['tools/pre-execute']({name:'pwsh',agent,arguments:{command}},()=>({kind:'allow'}))
  return {messages,command,controller,invoke,questions,writes,state,start,propose,shell,stop:()=>hooks['agent/turn-stopping']({agent,turn:1}),tool:()=>tool}
}

test('/init 在当前会话提交实际仓库指南任务，不宣称已经创建文件', async () => {
  const {messages,command,invoke} = harness()
  assert.equal(command.name,'init')
  assert.equal(command.input,undefined)
  const result = await invoke(' ')
  assert.equal(result.kind,'success')
  assert.match(result.text,/已提交/)
  assert.equal(messages.length,1)
  const [message] = messages
  assert.ok(message.id)
  assert.equal(message.role,'user')
  assert.equal(message.source.kind,'user')
  assert.equal(message.content[0].type,'text')
  const prompt = message.content[0].text
  for (const marker of ['# Repository Guidelines','200–400','Git','构建','命名','测试框架','Pull Request','只创建','CreateNew','不修改、不追加']) assert.ok(prompt.includes(marker),marker)
  assert.doesNotMatch(prompt,/待补充|极简\+|\/init --force/)
})

test('目录或链接不提交任务', async () => {
  for (const type of ['directory','symlink']) {
    const {messages,invoke} = harness({existing:{type}})
    assert.equal((await invoke()).kind,'error')
    assert.equal(messages.length,0)
  }
})

const changes = [
  {before:'目录 lib/',after:'目录 src/',reason:'源文件位于 src/'},
  {before:'命令 yarn',after:'命令 npm test',reason:'package.json 声明 test 脚本'},
]
const existing = {type:'file'}

test('已有指南先只读分析，逐项询问并确认后仅替换采纳项，保留换行与手写内容', async () => {
  const run = harness({existing,answers:['采纳推荐','保留原文','确认写入']})
  await run.start()
  assert.match(run.messages[0].content[0].text,/差异分析.*证据.*推荐/)
  assert.equal(run.tool().name,'review_agents_md')
  assert.equal((await run.invoke()).kind,'error')
  assert.equal((await run.shell('Get-Content AGENTS.md; git log -5 --oneline')).kind,'allow')
  assert.equal((await run.shell('Set-Content AGENTS.md bad')).kind,'deny')
  assert.equal((await run.shell('cat README.md > AGENTS.md')).kind,'deny')
  assert.deepEqual(run.writes,[])
  assert.match(await run.propose(changes),/写入 1 项，保留 1 项/)
  assert.equal(run.questions.length,3)
  assert.match(run.questions[0].options[0].label,/Recommended/)
  assert.match(run.questions[0].question,/原文：目录 lib\/\n推荐：目录 src\//)
  assert.doesNotMatch(run.questions[2].question,/npm test/)
  assert.deepEqual(run.writes,['目录 src/\r\n命令 yarn\r\n人工备注\r\n'])
  run.stop()
  assert.equal(run.tool(),undefined)
  assert.equal((await run.shell('Set-Content out.txt done')).kind,'allow')
})

test('自定义意见只重新拟定当前项，采纳剩余推荐也需最终确认', async () => {
  const run = harness({existing,answers:[{custom:'补充 tests 目录'},'其余全部按推荐','确认写入']})
  await run.start()
  assert.match(await run.propose(changes),/补充 tests 目录/)
  assert.deepEqual(run.writes,[])
  assert.match(await run.propose([changes[1]]),/原文保持不变/)
  await run.propose([{...changes[0],after:'目录 src/\n测试 tests/'}])
  assert.deepEqual(run.writes,['目录 src/\r\n测试 tests/\r\n命令 npm test\r\n人工备注\r\n'])
  assert.match(run.questions.at(-1).question,/修改 2 项/)
})

test('取消、跳过、全部保留和最终拒绝均不落盘', async () => {
  for (const answers of [[],['取消本次更新'],['保留原文','保留原文'],['其余全部按推荐','取消本次更新'],['采纳推荐','取消本次更新']]) {
    const run = harness({existing,answers})
    await run.start()
    await run.propose(changes)
    assert.deepEqual(run.writes,[])
  }
})

test('工作目录变化、并发修改、只读模式及自动维护区禁止写入', async () => {
  for (const update of [{cwd:path.resolve('other')},{version:{mtime:2}},{text:'发生并发修改'},{mode:'read-only'}]) {
    const run = harness({existing,answers:['其余全部按推荐','确认写入']})
    await run.start()
    Object.assign(run.state,update)
    await run.propose(changes)
    assert.deepEqual(run.writes,[])
  }
  const run = harness({existing})
  run.state.text = '<!-- delivery-guard:begin -->\n目录 lib/\n<!-- delivery-guard:end -->'
  await run.start()
  assert.match(await run.propose([changes[0]]),/自动维护区/)
  assert.deepEqual(run.questions,[])
  assert.deepEqual(run.writes,[])
})

test('不匹配、重复或重叠的原文不触发提问；相同内容无需修改', async () => {
  const run = harness({existing})
  await run.start()
  for (const edits of [[{...changes[0],before:'未知'}],[changes[0],changes[0]],[changes[0],{...changes[1],before:'lib/'}]]) {
    assert.match(await run.propose(edits),/候选差异无效/)
  }
  assert.match(await run.propose([{...changes[0],after:changes[0].before}]),/没有实质差异/)
  assert.deepEqual(run.questions,[])
  assert.deepEqual(run.writes,[])
})

test('拒绝强制覆盖、目录参数、只读、目录不明和缺少文件系统服务', async () => {
  for (const [options,input] of [[{},'--force'],[{},'subdir'],[{},'../other'],[{mode:'read-only'}],[{fs:false}],[{cwd:'relative'}]]) {
    const {messages,invoke} = harness(options)
    assert.equal((await invoke(input)).kind,'error')
    assert.equal(messages.length,0)
  }
})

test('取消命令不会唤醒模型', async () => {
  const {messages,controller,invoke} = harness()
  controller.abort()
  await assert.rejects(invoke(),{name:'AbortError'})
  assert.equal(messages.length,0)
})

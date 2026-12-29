import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { apply } from '../init.js'

function harness({existing,mode='workspace-write',fs=true,cwd=path.resolve('my project')} = {}) {
  const messages = []
  const agent = {session:{header:{cwd:path.resolve('other')}},followup:message=>messages.push(message)}
  const controller = new AbortController()
  const services = {
    workingDirectory:{get:session=>{assert.equal(session,agent.session);return cwd}},
    sandboxPolicy:{resolve:({session})=>{assert.equal(session,agent.session);return {mode}}},
    fs:fs && {
      resolve:async (file,options)=>{
        assert.equal(file,'AGENTS.md')
        assert.equal(options.cwd,cwd)
        assert.equal(options.signal,controller.signal)
        return {file}
      },
      stat:async target=>{assert.equal(target.file,'AGENTS.md');return existing},
    },
  }
  let command
  apply({get:key=>services[key],inject:(_,register)=>register({effect:fn=>fn(),commands:{register:entry=>{command=entry}}})})
  return {messages,command,controller,invoke:rawInput=>command.handler({agent,rawInput,signal:controller.signal})}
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

test('已有文件、目录或链接均不提交任务', async () => {
  for (const type of ['file','directory','symlink']) {
    const {messages,invoke} = harness({existing:{type}})
    assert.match((await invoke()).text,/未修改/)
    assert.equal(messages.length,0)
  }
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

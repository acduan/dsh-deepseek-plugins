import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'
import { risk } from '../policy.js'
import { guidance } from '../protocol.js'

function fixture(config) {
  const hooks = {}
  let status
  const agent = { session: { header: { cwd: process.cwd() } } }
  const ctx = {
    on(event, handler) { hooks[event] = handler },
    systemPrompt: { section: section => assert.match(section.text, /未验证/) },
    inject: (_, register) => register({ effect: create => create(), commands: { register: command => { status = command.handler } } }),
  }
  apply(ctx, config)
  async function call(name, args, error, owner = agent) {
    const exec = { name, arguments: args, agent: owner }
    const gate = await hooks['tools/pre-execute'](exec, () => ({ kind: 'allow' }))
    if (gate.kind !== 'allow') return gate.kind
    const result = await hooks['tools/execute'](exec, () => ({ isError: Boolean(error), content: [{ type: 'text', text: error || '' }] }))
    hooks['tools/result'](exec, result)
    return gate.kind
  }
  return { call, report: () => status({ agent }).text, record: usage => hooks['session/event'](agent.session, {type:'assistant/message',data:{usage}}) }
}

test('按任务选择规则，不依赖技能工具', () => {
  assert.match(guidance('将引用整理成word'), /源日期/)
  assert.match(guidance('Java 项目迁移'), /回滚/)
  assert.equal(guidance('你好'), '')
})

test('正常编译与输出重定向不误报，写入越界仍拦截', () => {
  const check = command => risk('pwsh', {command}, process.cwd())
  assert.equal(check('cmd /c build.cmd > build.log 2>&1'), undefined)
  assert.equal(check(`& 'D:\\Java Tools\\mvn.cmd' package 2>&1`), undefined)
  assert.equal(check('echo data > ../outside.txt'), 'scope')
  assert.equal(check('Set-Content .env value'), 'protected')
  assert.equal(check('New-Item -Path (Join-Path $env:TEMP job)'), 'scope')
})

test('自定义失败匹配、命令隔离及输出计数', async () => {
  const {call, report, record} = fixture({failureLimit:1,verifyPatterns:['CHECKME']})
  await call('pwsh',{command:'CHECKME'},'oops')
  assert.equal(await call('pwsh',{command:'CHECKME'}),'deny')
  assert.equal(await call('pwsh',{command:'npm test'}),'allow')
  record({outputTokens:31})
  record({outputTokens:42})
  assert.match(report(), /73 Token/)
})

test('数据库清理与脚本撰写分开，保留带条件的测试清理', () => {
  assert.equal(risk('pwsh', {command:`$q="DELETE FROM rpt_log; DELETE FROM rpt_fav;"; sqlcmd -Q $q`}), 'data')
  assert.equal(risk('execute_sql', {sql:'DELETE FROM [dbo].[rpt_log]'}), 'data')
  assert.equal(risk('execute_sql', {sql:'TRUNCATE TABLE rpt_fav'}), 'data')
  assert.equal(risk('execute_sql', {sql:'DELETE FROM rpt_fav WHERE run_id = 5'}), undefined)
  assert.equal(risk('write', {content:'DROP TABLE sample;'}), undefined)
})

test('整盘扫描不同于工作区统计', () => {
  assert.equal(risk('pwsh', {command:`Get-ChildItem -Path 'C:\\','D:\\' -Recurse -Filter 'soffice.exe'`}), 'scan')
  assert.equal(risk('pwsh', {command:'(Get-ChildItem -Recurse -File | Measure-Object Length -Sum).Sum / 1MB'}), undefined)
})

test('检查越界补丁移动、临时目录及正常写入', () => {
  const root = process.cwd()
  assert.equal(risk('apply_patch', {input:'*** Update File: x\n*** Move to: ../away'}, root), 'scope')
  assert.equal(risk('pwsh', {command:'Out-File -Encoding utf8 "$env:TEMP\\rpt_cols.txt"'}, root), 'scope')
  assert.equal(risk('edit', {file_path:'src/main.java'}, root), undefined)
})

test('同一引擎不同文件连续失败，按 Agent 隔离', async () => {
  const {call} = fixture()
  const error = 'LibreOffice conversion failed'
  await call('document_render', {file:'doc'}, error)
  await call('document_convert', {file:'mini'}, error)
  assert.equal(await call('document_render', {}), 'deny')
  assert.equal(await call('document_render', {}, '', {}), 'allow')
  assert.equal(await call('read', {}), 'allow')
})

test('相同失败止损，修复后仍可回归，成功不设总次数', async () => {
  const {call} = fixture()
  const args = {command:'mvn test'}
  await call('pwsh', args, 'compile error')
  await call('pwsh', args, 'compile error')
  assert.equal(await call('pwsh', args), 'deny')
  await call('edit', {file_path:'main.java'})
  for (let round = 0; round < 5; round++) assert.equal(await call('pwsh', args), 'allow')
})

test('观察模式只计数，不回显命令或参数', async () => {
  const {call, report} = fixture({enforce:false})
  assert.equal(await call('execute_sql', {sql:'DELETE FROM private_table'}), 'allow')
  assert.match(report(), /观察.*命中 1/)
  assert.doesNotMatch(report(), /private_table/)
})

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
    const result = await hooks['tools/execute'](exec, () => typeof error === 'object' ? error : ({ isError: Boolean(error), content: [{ type: 'text', text: error || '' }] }))
    hooks['tools/result'](exec, result)
    return gate.kind
  }
  async function step(turn, text) {
    const messages = text ? [{source:{kind:'user'},content:[{text}]}] : []
    const decision = await hooks['agent/pre-step']({messages,agent,turn}, () => ({kind:'enter',messages}))
    return decision.messages.at(-1)?.content[0].text ?? ''
  }
  return { call, step, report: () => status({ agent }).text, record: usage => hooks['session/event'](agent.session, {type:'assistant/message',data:{usage}}) }
}

test('第三次成功预览后只提醒一次，不拦截后续验证，不跨轮', async () => {
  const {call,step} = fixture({autoMemory:false})
  await step(1,'整理成 Word')
  const render = error => call('pwsh',{command:'page.get_pixmap(dpi=110)'},error)
  await render('failed')
  await render()
  await render()
  assert.equal(await step(1),'')
  await render()
  assert.match(await step(1),/多次生成预览/)
  assert.equal(await render(),'allow')
  assert.equal(await step(1),'')
  await step(2,'你好')
  for (let count=0;count<3;count++) await render()
  assert.equal(await step(2),'')
})

test('五条执行规则随守卫注册一次，不依赖用户关键词', () => {
  const sections = []
  apply({on() {}, inject() {}, systemPrompt:{section:section => sections.push(section)}})
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'focus-guard:protocol')
  for (const rule of ['先想清目标', '做一次必要验证', '只做被要求的改动', '不浏览、搜索、枚举', '结尾只说结果']) {
    assert.equal(sections[0].text.split(rule).length, 2)
  }
})

test('同一文档两次复验一致才追加提醒，不影响精调要求', async () => {
  const {call,step,report,record} = fixture({autoMemory:false})
  const render = (name,pass=true) => call('pwsh',{command:'$doc.ExportAsFixedFormat($pdf,17)'},{content:[{type:'text',text:`saved ${name}.docx\nverify: body_equal=${pass}`}]})
  await step(1,'生成 Word')
  for (let count=0; count<3; count++) await render('item')
  assert.match(await step(1),/多次生成预览/)
  record({outputTokens:123})
  await render('item')
  await render('second')
  assert.equal(await step(1),'')
  await render('second',false)
  await render('second')
  assert.equal(await step(1),'')
  await render('second')
  assert.match(await step(1),/同一文档/)
  assert.equal(await step(1),'')
  assert.match(report(),/收尾提醒后：.*工具 5 次，输出 123 Token/)
  await step(2,'对 Word 逐页优化')
  for (let count=0; count<5; count++) await render('item')
  assert.equal(await step(2),'')
  assert.doesNotMatch(report(),/收尾提醒后/)
})

test('异常提示区分最后一帧，每轮只提醒一次，不拦截修复', async () => {
  const {call,step} = fixture({autoMemory:false})
  await step(1,'开发')
  const fail = line => call('pwsh',{command:`python script.py ${line}`},`  File "script.py", line ${line}, in build\nValueError: too many values to unpack (expected 2)`)
  await fail(107)
  await fail(128)
  assert.equal(await step(1),'')
  await fail(128)
  assert.match(await step(1), /相同位置/)
  assert.equal(await fail(128),'allow')
  assert.equal(await step(1),'')
  assert.equal(await step(2),'')
})

test('引用转文档限制未指定的 ZIP 读取，显式指定和其他任务不受影响', async () => {
  const {step,call} = fixture({autoMemory:false})
  const code = "zipfile.ZipFile('测试.zip').infolist()"
  await step(1,'@引用 整理成 Word')
  assert.equal(await call('pwsh',{command:code}),'deny')
  assert.equal(await call('cua_run_code',{code}),'deny')
  await step(1,'同时使用测试.zip')
  assert.equal(await call('pwsh',{command:code}),'allow')
  assert.equal(await call('pwsh',{command:code.replace('测试','其他')}),'deny')
  assert.equal(await call('pwsh',{command:code + '; unzip other.zip'}),'deny')
  await step(1,'不要读取测试.zip')
  assert.equal(await call('pwsh',{command:code}),'deny')
  await step(2,'开发')
  assert.equal(await call('pwsh',{command:code}),'allow')
})

test('内部失败同时影响统计、预览与重复验证守卫', async () => {
  const {step,call,report} = fixture({autoMemory:false,failureLimit:1})
  await step(1,'生成 Word')
  const args = {code:'page.get_pixmap(); npm test'}
  await call('cua_run_code',args,{isError:false,content:[{type:'text',text:'status 1 stderr Traceback (most recent call last):'}]})
  assert.match(report(), /错误 1.*预览调用 0 次/)
  assert.equal(await call('cua_run_code',args),'deny')
})

test('两次同目标写入失败触发提醒，不要求脚本超过阈值', async () => {
  const {step,call} = fixture({autoMemory:false})
  await step(1,'开发')
  const fail = file => call('pwsh',{command:`$path = Join-Path $dir '${file}'\n[IO.File]::WriteAllText($path, $content)`},'failed')
  await fail('one.py')
  await fail('other.py')
  assert.equal(await step(1),'')
  await fail('one.py')
  assert.match(await step(1),/同一目标/)
  assert.equal(await step(1),'')
})

test('重复通过的测试只提醒一次，仍允许继续验证', async () => {
  const {step,call} = fixture({autoMemory:false})
  await step(1,'Maven 开发')
  const build = () => call('pwsh',{command:'mvn verify'},{content:[{type:'text',text:'[INFO] BUILD SUCCESS'}]})
  await build()
  await build()
  assert.match(await step(1),/重复成功/)
  assert.equal(await build(),'allow')
  assert.equal(await step(1),'')
})

test('长脚本失败后仅建议一次局部修补', async () => {
  const {step,call} = fixture({autoMemory:false})
  await step(1,'生成 Word')
  await call('pwsh',{command:'print(1)\n'.repeat(1024)},'failed')
  assert.match(await step(1),/局部修补/)
  assert.equal(await step(1),'')
})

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

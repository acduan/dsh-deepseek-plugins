import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'
import { risk } from '../policy.js'
import { guidance } from '../protocol.js'

function fixture(config) {
  const hooks = {}
  const commands = new Map()
  const agent = { session: { header: { cwd: process.cwd() } } }
  const ctx = {
    on(event, handler) { hooks[event] = handler },
    systemPrompt: { section: section => assert.match(section.text, /未验证/) },
    inject: (_, register) => register({ effect: create => create(), commands: { register: command => commands.set(command.name,command.handler) } }),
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
  const emit = (type, time, data) => hooks['session/event'](agent.session, {type,time,data})
  const report = () => commands.get('delivery-status')({agent}).text
  const benefit = () => commands.get('delivery-benefit')({agent}).text
  return { call, step, emit, report, benefit, record: usage => emit('assistant/message', undefined, {usage}) }
}

test('同目标核验异常聚合，辅助写入与无关读取不清零，断言失败不建议跳过', async () => {
  const {emit,step,call,report,record} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'转换数据为 CSV')
  const fail = (command,error='Traceback (most recent call last):\nValueError: bad tool') => call('pwsh',{command},error)
  await fail('python verify_csv.py one.csv')
  await call('pwsh',{command:'Set-Content verify_csv.py fixed'})
  await fail('python check_csv.py other.csv')
  await call('pwsh',{command:'cat notes.txt'},{content:[{type:'text',text:'read'}]})
  record({outputTokens:30})
  assert.doesNotMatch(await step(1),/核验工具自身/)
  await fail('node audit.mjs one.csv')
  assert.match(await step(1),/核验工具自身/)
  assert.match(report(),/同目标失败 2 次，降级建议 1 次/)
  assert.doesNotMatch(await step(1),/核验工具自身/)
  await step(2,'核验 HTML')
  await fail('python check.py index.html','AssertionError: missing column')
  await fail('node verify.js index.html','AssertionError: missing column')
  assert.doesNotMatch(await step(2),/核验工具自身/)
  assert.match(report(),/核验未通过/)
})

test('精确重复核验可拦截，换工具、修复核验器或进入新轮后允许执行', async () => {
  const {step,call} = fixture({autoMemory:false})
  await step(1,'核验数据')
  const check = () => call('pwsh',{command:'python verify.py'},'SyntaxError: invalid')
  await check()
  await check()
  await call('pwsh',{command:'Set-Content extract.py data'})
  assert.equal(await check(),'deny')
  assert.equal(await call('pwsh',{command:'node check.js'}),'allow')
  await call('pwsh',{command:'Set-Content verify.py fixed'})
  assert.equal(await check(),'allow')
  await check()
  await step(2,'重新核验')
  assert.equal(await check(),'allow')
})

test('按响应而不是并行工具计数，通用验收后检测停滞，真实编辑恢复制作', async () => {
  const {emit,step,call,report,record} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'开发')
  const check = () => call('pwsh',{command:'npm test'},{content:[{type:'text',text:'4 passed'}]})
  record({outputTokens:100})
  await call('edit',{file_path:'index.ts'})
  await step(1)
  record({outputTokens:42})
  await check()
  await step(1)
  assert.doesNotMatch(report(),/收尾观察后/)
  record({outputTokens:50})
  await call('pwsh',{command:'npm run build'},{content:[{type:'text',text:'built in 30ms'}]})
  await step(1)
  assert.match(report(),/收尾观察后/)
  for (let round=1;round<=3;round++) {
    record({outputTokens:50})
    await check()
    await check()
    const message = await step(1)
    if (round === 3) assert.match(message,/收尾后/)
    assert.match(report(),new RegExp(`连续无新证据 ${round} 轮`))
  }
  record({outputTokens:30})
  await call('edit',{file_path:'index.ts'})
  await step(1)
  assert.match(report(),/已变更，待核验；连续无新证据 0 轮/)
})

test('同轮混合写入与核验不提前收尾，后续独立核验可以重用原命令',async () => {
  const {step,call,report,record,emit} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'修改代码')
  const tests = () => call('pwsh',{command:'npm test'},{content:[{type:'text',text:'4 passed'}]})
  record({outputTokens:60})
  await call('edit',{file_path:'index.ts'})
  await tests()
  await step(1)
  assert.match(report(),/已变更，待核验/)
  record({outputTokens:60})
  await call('pwsh',{command:'npm run build'},{content:[{type:'text',text:'BUILD SUCCESS'}]})
  await step(1)
  assert.doesNotMatch(report(),/收尾观察后/)
  record({outputTokens:60})
  await tests()
  await step(1)
  assert.match(report(),/收尾观察后/)
})

test('有变更的集中生成不因峰值催促，混合异常只提示补救失败项', async () => {
  const {step,emit,record,call,report} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'只修改主题')
  record({outputTokens:32000})
  await call('edit',{file_path:'theme.css'})
  assert.equal(await step(1),'')
  record({outputTokens:70})
  await call('pwsh',{command:'npm test'},'AssertionError: missing theme')
  await call('pwsh',{command:'cat theme.css'},{content:[{type:'text',text:'color:red'}]})
  assert.match(await step(1),/保留仍有效的结果/)
  record({outputTokens:50})
  await call('edit',{file_path:'theme.css'})
  emit('turn/end',Date.now()+1000,{reason:{kind:'completed'}})
  assert.match(report(),/响应参考 4 次.*工具批次 3，多工具 1，有变更或核验证据 2，部分异常 1，断言失败后修改 1/)
})

test('连续不同探查只在实施任务提醒，多个并行读取按一轮计数',async () => {
  for (const request of ['优化接口','只读分析如何优化接口','优化生产库']) {
    const {step,emit,record,call,report} = fixture({autoMemory:false})
    emit('turn/start',Date.now())
    await step(1,request)
    for (let round=1;round<=5;round++) {
      record({outputTokens:10})
      for (const file of ['a','b']) await call('pwsh',{command:`cat ${file}${round}`},{content:[{type:'text',text:`${file}${round}`}]})
      const notice = await step(1)
      assert.equal(notice.includes('轮探查'),request==='优化接口' && round===5)
    }
    assert.match(report(),/连续探查 5 轮/)
  }
})

test('查询无匹配不触发失败，断言缺陷单列并阻止收尾',async () => {
  const {step,emit,call,report} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'开发接口')
  await call('pwsh',{command:'rg "one|two" src | Select-Object -First 10'},'[exit code: 1]')
  await call('pwsh',{command:'npm test'},'AssertionError: missing column')
  await call('pwsh',{command:'npm run build'},{content:[{type:'text',text:'BUILD SUCCESS'}]})
  await step(1)
  assert.match(report(),/执行错误 0，查询无结果 1，断言失败 1/)
  assert.doesNotMatch(report(),/收尾观察后/)
})

test('纯知识问答跳过专项指引，局部修改不附带构建探测', () => {
  assert.equal(guidance('Java 的泛型是什么意思？'),'')
  assert.match(guidance('解释当前 Java 项目的配置'),/JDK/)
  assert.match(guidance('仅修改页面按钮颜色'),/局部改动/)
  assert.match(guidance('仅修改数据库中的文案'),/数据库方言/)
})

test('连续分步探查只提示合并一次，已同轮读取不打扰', async () => {
  const {emit,step,call} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'开发功能')
  const read = command => call('pwsh',{command})
  await read('pwd')
  await read('ls')
  assert.equal(await step(1),'')
  await read('cat a.js')
  assert.equal(await step(1),'')
  await read('cat b.js')
  assert.match(await step(1),/同轮发出/)
  await read('cat c.js')
  assert.equal(await step(1),'')
})

test('单文件表头只给相关指引，分开记录布局和预览，轻量任务只提醒一次', async () => {
  const {step,call,emit,report} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  const prompt = await step(1,'给出简单管理后台的表格表头（含组合列头）样式来5组风格，5种风格在同一html文件')
  assert.match(prompt,/共享结构/)
  assert.doesNotMatch(prompt,/数据库|回滚|主数据|迁移|锁文件/)
  emit('assistant/message',Date.now(),{message:{content:'预计 90–150 秒｜轻量｜生成预算 12000 Token'}})
  await call('cua_run_code',{code:'document.body.scrollWidth'},{content:[{type:'text',text:'DESKTOP_LAYOUT { scrollWidth: 1440 }'}]})
  assert.equal(await step(1),'')
  for (let count=0;count<3;count++) assert.equal(await call('read_image',{file_path:`${count}.png`}), 'allow')
  assert.match(await step(1),/合并核对/)
  assert.equal(await step(1),'')
  assert.match(report(),/视觉核对.*布局检查 1 次，查看预览 3 次/)
})

test('收益只按失败组估算一次，区分环境，脚本修复后允许回归', async () => {
  const {call,benefit,record} = fixture({autoMemory:false})
  record({inputTokens:400,outputTokens:35})
  const args = {command:'npm test',env:{MODE:'private'}}
  await call('pwsh',args,'failed')
  await call('pwsh',args,'failed')
  assert.equal(await call('pwsh',{...args,command:'  npm test  '}),'deny')
  assert.equal(await call('pwsh',args),'deny')
  assert.equal(await call('pwsh',{...args,env:{MODE:'other'}}),'allow')
  assert.match(benefit(), /输入 400，输出 35/)
  assert.match(benefit(), /重复验证失败 2 次.*\n.*\n.*1 组/)
  assert.doesNotMatch(benefit(),/private|npm test/)
  await call('pwsh',{command:'Set-Content file.js fixed'})
  assert.equal(await call('pwsh',args),'allow')
})

test('观察命中不折算收益', async () => {
  const {call,benefit} = fixture({enforce:false,failureLimit:1})
  await call('pwsh',{command:'npm test'},'failed')
  assert.equal(await call('pwsh',{command:'npm test'}),'allow')
  assert.match(benefit(), /仅观察 1 次/)
  assert.match(benefit(), /暂无可比样本/)
})

test('普通脚本重复失败和跨命令重复验证只提醒，不硬拦截', async () => {
  const {call,step,benefit} = fixture({autoMemory:false})
  await step(1,'开发')
  for (const command of ['python task.py','python other.py','python task.py']) {
    assert.equal(await call('pwsh',{command},'failed'),'allow')
  }
  assert.match(await step(1), /同一脚本/)
  assert.equal(await step(1),'')
  for (const command of ['npm test','npm run build','npm test']) {
    await call('pwsh',{command},{content:[{type:'text',text:'10 passed'}]})
  }
  assert.match(await step(1), /重复成功/)
  assert.match(benefit(), /重复操作提醒 2 次/)
})

test('初估独立于 Token 事件，超时只统计不注入，结束后按初估对比', async () => {
  const {emit,step,report} = fixture({autoMemory:false})
  const start = Date.now() - 85000
  emit('turn/start', start)
  await step(1,'开发功能')
  emit('assistant/message', start + 1000, {message:{content:[{type:'text',text:'**预计 60–100 秒**｜修复'}]}})
  assert.equal(await step(1), '')
  assert.equal(await step(1), '')
  emit('assistant/message', Date.now(), {message:{content:'预计 2–3 分钟'}})
  emit('turn/end', start + 110000)
  assert.match(report(), /初估 60–100 秒，实际 110 秒，超时 10 秒/)
  emit('turn/start', Date.now() - 120000)
  await step(2,'你好')
  emit('assistant/message', Date.now(), {message:{content:'预计 1–1.5 分钟'}})
  assert.equal(await step(2), '')
  assert.equal(await step(2), '')
})

test('模型计划扩展和高输出分开提示，不重复打扰，不跨轮', async () => {
  const {emit,step,record,report,benefit} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'给出简单管理后台表头，5种风格在同一html文件')
  emit('assistant/message',Date.now(),{message:{content:'预计 180–300 秒｜标准｜制作表头、排序、筛选'},usage:{outputTokens:192}})
  assert.match(await step(1),/排序、筛选/)
  record({outputTokens:30954})
  assert.match(await step(1),/单次峰值 30954/)
  record({outputTokens:40197})
  assert.equal(await step(1),'')
  assert.match(report(),/输出峰值 40197/)
  assert.match(benefit(),/效率提醒 2 次/)
  emit('turn/start',Date.now())
  await step(2,'第二次')
  assert.equal(await step(2),'')
})

test('验证证据只提示核对，修改后复查不算重复，同版本重看才提醒', async () => {
  const {emit,step,call} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'开发页面')
  await call('edit',{file_path:'a.html'})
  const inspect = () => call('read_image',{file_path:'preview.png'})
  await inspect()
  await call('edit',{file_path:'a.html'})
  await inspect()
  assert.equal(await step(1),'')
  await inspect()
  assert.match(await step(1),/合并核对/)
  await call('pwsh',{command:'npm test'},{content:[{type:'text',text:'3 passed'}]})
  assert.match(await step(1),/全部满足即交付/)
})

test('探查相同命令和输出才计数，观察模式不注入', async () => {
  for (const enforce of [true,false]) {
    const {emit,step,call} = fixture({autoMemory:false,enforce})
    emit('turn/start',Date.now())
    await step(1,'寻找配置')
    const scan = text => call('pwsh',{command:'Get-ChildItem'},{content:[{type:'text',text}]})
    await scan('a'); await scan('b'); await scan('a')
    assert.equal(await step(1),'')
    await scan('a')
    assert.equal((await step(1)).includes('同一探查'),enforce)
  }
})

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
  for (const rule of ['先想清目标', '每轮用户新消息', '在调用工具前告知', '简单对话同一条紧接答案', '从交付倒排', '剩余时间和修订后的总时长', '做一次必要验证', '只做被要求的改动', '不浏览、搜索、枚举', '结尾只说结果']) {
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
  assert.match(report(),/收尾观察后：.*工具 1 次，输出 0 Token/)
  await step(2,'对 Word 逐页优化')
  for (let count=0; count<5; count++) await render('item')
  assert.equal(await step(2),'')
  assert.doesNotMatch(report(),/收尾观察后/)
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

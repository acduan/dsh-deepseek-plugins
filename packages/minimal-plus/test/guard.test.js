import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'
import { apply as installPanel } from '../feedback.js'
import { risk } from '../policy.js'
import { guidance } from '../protocol.js'

test('CSS 字符串和写入值不是重定向或路径', () => {
  const check = command => risk('pwsh',{command},process.cwd())
  const css = '.mark > i:nth-child(2) { inset: 8px; }'
  for (const literal of [`@'\n${css}\n'@`, `"${css}"`, `'${css}'`]) {
    assert.equal(check(`$css = ${literal}\nSet-Content ./dashboard.css $css`),undefined)
    assert.equal(check(`$css = ${literal}\nSet-Content '../outside.css' $css`),'scope')
  }
  assert.equal(check('Add-Content -Path $target -Value "/* loader */"'),undefined)
  assert.equal(check('Add-Content -Value "/* loader */" -Path ../outside.css'),'scope')
  assert.equal(check(`echo "${css}" > ../outside.css`),'scope')
})

function fixture(config) {
  const hooks = {}
  const commands = new Map()
  const logs = []
  let route
  installPanel({inject:(_,register)=>register({effect:fn=>fn(),connection:{fetch:{register:entry=>{route=entry}}}})})
  const agent = { session: { header: { cwd: process.cwd() } } }
  const ctx = {
    logger:{info:line=>logs.push(line)},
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
  const report = async () => {
    const key = commands.get('delivery-monitor')({agent}).text
    return (await route.fetch(new Request('http://localhost/',{headers:{'x-monitor-key':key}}))).json()
  }
  const gate = command => hooks['tools/pre-execute']({name:'pwsh',arguments:{command},agent},()=>({kind:'allow'}))
  return { gate, call, step, emit, report, logs, commands, record: usage => emit('assistant/message', undefined, {usage}) }
}

test('启动与读取独立授权，连续拒绝提醒不跨轮', async () => {
  const {step,gate} = fixture({autoMemory:false})
  await step(1,'读取 target/app.jar')
  const command = 'java -jar target/app.jar'
  assert.match((await gate(command)).reason,/启动 Java/)
  assert.match((await gate(command)).reason,/连续被拒/)
  await step(2,'允许启动 target/app.jar')
  assert.equal((await gate(command)).kind,'allow')
  assert.equal((await gate('jar tf target/app.jar')).kind,'deny')
  assert.doesNotMatch((await gate('java -jar target/other.jar')).reason,/连续被拒/)
  await step(3,'核实项目')
  assert.equal((await gate(command)).kind,'deny')
})

test('预览描述变化不算新证据，持续停滞只补充一次提示', async () => {
  const {step,call} = fixture({autoMemory:false})
  await step(1,'设计大屏')
  const hints = []
  for (let round=0;round<5;round++) {
    await call('read_image',{path:'screen.png',description:`检查 ${round}`})
    hints.push(await step(1))
  }
  assert.match(hints[1],/相同预览/)
  assert.match(hints[3],/多轮重复/)
  assert.equal(hints[4],'')
})

test('守卫只注册实时监护命令', () => {
  assert.deepEqual([...fixture().commands.keys()],['delivery-monitor'])
})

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
  assert.equal((await report()).failures,2)
  assert.equal((await report()).fallbacks,1)
  assert.doesNotMatch(await step(1),/核验工具自身/)
  await step(2,'核验 HTML')
  await fail('python check.py index.html','AssertionError: missing column')
  await fail('node verify.js index.html','AssertionError: missing column')
  assert.doesNotMatch(await step(2),/核验工具自身/)
  assert.equal((await report()).delivery,'核验未通过')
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
  record({outputTokens:42})
  await check()
  await step(1)
  for (let round=1;round<=3;round++) {
    record({outputTokens:50})
    await check()
    await check()
    const message = await step(1)
    if (round === 1) assert.match(message,/重复成功.*全部达标即交付/)
    else assert.equal(message,'')
    assert.equal((await report()).idle,round)
  }
  record({outputTokens:30})
  await call('edit',{file_path:'index.ts'})
  await step(1)
  assert.equal((await report()).delivery,'已变更，待核验')
  assert.equal((await report()).idle,0)
})

test('构建不能代替测试，其他用例成功不能清除失败，修复并复验后只提示一次', async () => {
  const {emit,step,call,report} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'开发并测试两个模块')
  const check = (command,text) => call('pwsh',{command},{content:[{type:'text',text}]})
  await check('npm run build','BUILD SUCCESS')
  assert.equal(await step(1),'')
  assert.notEqual((await report()).phase,'收尾')
  await check('npm test -- a','1 failed')
  await check('npm test -- b','2 passed')
  assert.equal(await step(1),'')
  assert.equal((await report()).delivery,'核验未通过')
  assert.notEqual((await report()).phase,'收尾')
  await call('edit',{file_path:'a.js'})
  await check('npm test -- a','1 passed')
  assert.equal(await step(1),'')
  assert.notEqual((await report()).delivery,'核验未通过')
  assert.notEqual((await report()).phase,'收尾')
  await check('npm test -- a','1 passed')
  assert.match(await step(1),/全部达标即交付/)
  assert.equal((await report()).phase,'收尾')
  assert.equal(await step(1),'')
  await check('npm test -- b','AssertionError: missing value\n2 passed')
  assert.equal((await report()).delivery,'核验未通过')
  assert.notEqual((await report()).phase,'收尾')
})

test('单独预览或首次有效核验均不催促，只有同版重复才提醒，逐页任务除外', async () => {
  for (const detailed of [false,true]) {
    const {emit,step,call,report} = fixture({autoMemory:false})
    emit('turn/start',Date.now())
    await step(1,detailed ? 'Word 逐页核对' : '生成 Word')
    await call('document_render',{})
    assert.equal(await step(1),'')
    assert.notEqual((await report()).phase,'收尾')
    await call('pwsh',{command:'python verify.py'},{content:[{type:'text',text:'body_equal=true'}]})
    assert.equal(await step(1),'')
    await call('document_render',{})
    assert.equal((await step(1)).includes('全部达标即交付'),!detailed)
    assert.equal((await report()).phase==='收尾',!detailed)
  }
})

test('纯知识问答跳过专项指引，局部修改不附带构建探测', () => {
  assert.equal(guidance('Java 的泛型是什么意思？'),'')
  assert.match(guidance('解释当前 Java 项目的配置'),/JDK/)
  assert.match(guidance('仅修改页面按钮颜色'),/局部改动/)
  assert.match(guidance('仅修改数据库中的文案'),/数据库方言/)
})

test('读取不同内容不干预，不推断相邻读取必然可以合并', async () => {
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
  assert.equal(await step(1),'')
  await read('cat c.js')
  assert.equal(await step(1),'')
})

test('通用任务复用相同的环境与文件证据，参数、目录或证据变化时允许补查', async () => {
  for (const [request,first,second] of [
    ['处理 CSV','node --version','node -v'],
    ['修改源文件','Get-Content -Raw config.yml','cat config.yml'],
    ['整理文档','Get-Command python','Get-Command python'],
    ['生成报表','Get-Item input.txt','Get-Item input.txt'],
  ]) {
    const {step,call} = fixture({autoMemory:false})
    await step(1,request)
    const inspect = async (command,text,cwd='work') => {
      await call('pwsh',{command,cwd},{content:[{type:'text',text}]})
      return step(1)
    }
    assert.equal(await inspect(first,'a'),'')
    assert.equal(await inspect(second,'a','other'),'')
    assert.equal(await inspect(first,'b'),'')
    assert.match(await inspect(second,'b'),/同一探查.*直接实施/)
    assert.equal(await inspect(first,'b'),'')
  }
})

test('单文件表头只给相关指引，分开记录布局和预览，不下发额度', async () => {
  const {step,call,emit,report} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  const prompt = await step(1,'给出简单管理后台的表格表头（含组合列头）样式来5组风格，5种风格在同一html文件')
  assert.match(prompt,/共享结构/)
  assert.doesNotMatch(prompt,/数据库|回滚|主数据|迁移|锁文件/)
  emit('assistant/message',Date.now(),{message:{content:'预计 90–150 秒｜轻量｜生成预算 12000 Token'}})
  await call('cua_run_code',{code:'document.body.scrollWidth'},{content:[{type:'text',text:'DESKTOP_LAYOUT { scrollWidth: 1440 }'}]})
  assert.equal((await report()).budget,undefined)
  assert.equal(await step(1),'')
  for (let count=0;count<3;count++) assert.equal(await call('read_image',{file_path:`${count}.png`}), 'allow')
  assert.equal(await step(1),'')
  const live = await report()
  assert.equal(live.phase,'视觉核对')
  assert.equal(live.layouts,1)
  assert.equal(live.images,3)
})

test('失败限制区分环境，脚本修复后允许回归', async () => {
  const {call} = fixture({autoMemory:false})
  const args = {command:'npm test',env:{MODE:'private'}}
  await call('pwsh',args,'failed')
  await call('pwsh',args,'failed')
  assert.equal(await call('pwsh',{...args,command:'  npm test  '}),'deny')
  assert.equal(await call('pwsh',args),'deny')
  assert.equal(await call('pwsh',{...args,env:{MODE:'other'}}),'allow')
  await call('pwsh',{command:'Set-Content file.js fixed'})
  assert.equal(await call('pwsh',args),'allow')
})

test('观察模式只记录重复失败不拦截', async () => {
  const {call,logs} = fixture({enforce:false,failureLimit:1})
  await call('pwsh',{command:'npm test'},'failed')
  assert.equal(await call('pwsh',{command:'npm test'}),'allow')
  assert.deepEqual(logs,['[focus-guard] WOULD DENY: repeat'])
})

test('普通脚本重复失败和跨命令重复验证只提醒，不硬拦截', async () => {
  const {call,step} = fixture({autoMemory:false})
  await step(1,'开发')
  for (const command of ['python task.py','python other.py','python task.py']) {
    assert.equal(await call('pwsh',{command},'failed'),'allow')
  }
  assert.match(await step(1), /同一操作反复失败/)
  assert.equal(await step(1),'')
  for (const command of ['npm test','npm run build']) {
    await call('pwsh',{command},{content:[{type:'text',text:'10 passed'}]})
    assert.equal(await step(1),'')
  }
  await call('pwsh',{command:'npm test'},{content:[{type:'text',text:'10 passed'}]})
  assert.match(await step(1), /重复成功/)
  assert.equal(await step(1),'')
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
  assert.deepEqual((await report()).initial,{low:60,high:100})
  assert.equal((await report()).elapsed,110)
  emit('turn/start', Date.now() - 120000)
  await step(2,'你好')
  emit('assistant/message', Date.now(), {message:{content:'预计 1–1.5 分钟'}})
  assert.equal(await step(2), '')
  assert.equal(await step(2), '')
})

test('大额输出但持续产生新成果时只记录用量，不发出执行指令', async () => {
  const {emit,step,call,record,report} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'给出简单管理后台表头，5种风格在同一html文件')
  emit('assistant/message',Date.now(),{message:{content:'预计 180–300 秒｜标准｜制作表头、排序、筛选'},usage:{outputTokens:192}})
  assert.equal(await step(1),'')
  for (const outputTokens of [30954,45000,50197]) {
    record({outputTokens})
    await call('edit',{file_path:'headers.html',content:String(outputTokens)})
    assert.equal(await step(1),'')
  }
  assert.equal((await report()).peak,50197)
  assert.deepEqual((await report()).signals,[])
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
  assert.match(await step(1),/重复调用相同预览/)
  await call('pwsh',{command:'npm test'},{content:[{type:'text',text:'3 passed'}]})
  assert.equal(await step(1),'')
  assert.equal(await call('pwsh',{command:'npm test'},{content:[{type:'text',text:'3 passed'}]}),'allow')
  assert.doesNotMatch(await step(1),/达标即交付/)
})

test('探查相同命令和输出才计数，观察模式不注入', async () => {
  for (const enforce of [true,false]) {
    const {emit,step,call} = fixture({autoMemory:false,enforce})
    emit('turn/start',Date.now())
    await step(1,'寻找配置')
    const scan = text => call('pwsh',{command:'Get-ChildItem'},{content:[{type:'text',text}]})
    await scan('a'); await scan('b')
    assert.equal(await step(1),'')
    await scan('a')
    assert.equal(await step(1),'')
    await scan('a')
    assert.equal((await step(1)).includes('同一探查'),enforce)
  }
})

test('同一预览重复时提醒复用，不拦截后续验证，不跨轮', async () => {
  const {call,step} = fixture({autoMemory:false})
  await step(1,'整理成 Word')
  const render = error => call('pwsh',{command:'page.get_pixmap(dpi=110)'},error)
  await render('failed')
  await render()
  await render()
  assert.equal(await step(1),'')
  await render()
  const message = await step(1)
  assert.match(message,/重复调用相同预览/)
  assert.doesNotMatch(message,/达标即交付/)
  assert.equal(await render(),'allow')
  assert.equal(await step(1),'')
  await step(2,'你好')
  for (let count=0;count<3;count++) await render()
  assert.equal(await step(2),'')
})

test('执行目标与安全边界仅注册一次，不要求预算、模式或计划前缀', () => {
  const sections = []
  apply({on() {}, inject() {}, systemPrompt:{section:section => sections.push(section)}})
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'focus-guard:protocol')
  assert.equal(sections[0].text.includes('0x201C'),process.platform === 'win32')
  assert.doesNotMatch(sections[0].text,/轻量|标准模式|生成预算|预计 时长|调用工具前告知/)
  for (const rule of ['充足预算，最短路径，完整执行，集中验证，达标即停','已给路径直接访问目标','信息已足够就立即实施','回读实际产物并断言','安全边界','被拦截不得绕过','未验证']) {
    assert.equal(sections[0].text.split(rule).length, 2)
  }
})

test('同一文档重存或更换目标后不复用旧证据，不因保存或预览次数催交付', async () => {
  const {call,step,report,emit} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  const render = (name,pass=true) => call('pwsh',{command:'$doc.ExportAsFixedFormat($pdf,17)'},{content:[{type:'text',text:`saved ${name}.docx\nverify: body_equal=${pass}`}]})
  await step(1,'生成 Word')
  for (let count=0; count<3; count++) await render('item')
  assert.equal(await step(1),'')
  await render('item')
  await render('second')
  assert.equal(await step(1),'')
  await render('second',false)
  await render('second')
  assert.equal(await step(1),'')
  await render('second')
  assert.equal(await step(1),'')
  assert.notEqual((await report()).phase,'收尾')
  await step(2,'对 Word 逐页优化')
  for (let count=0; count<5; count++) await render('item')
  assert.equal(await step(2),'')
  assert.notEqual((await report()).phase,'收尾')
})

test('异常提示区分最后一帧，每轮只提醒一次，不拦截修复', async () => {
  const {call,step} = fixture({autoMemory:false})
  await step(1,'开发')
  const fail = line => call('pwsh',{command:`python script.py ${line}`},`  File "script.py", line ${line}, in build\nValueError: too many values to unpack (expected 2)`)
  await fail(107)
  await fail(128)
  assert.equal(await step(1),'')
  await fail(128)
  assert.match(await step(1), /反复失败/)
  assert.equal(await fail(128),'allow')
  assert.equal(await step(1),'')
  assert.equal(await step(2),'')
})

test('所有任务均须明确指定要读取、列出或解压的压缩包', async () => {
  for (const [file,command] of [
    ['input.ZIP','unzip -l input.ZIP'],
    ['input.rar','unrar x input.rar'],
    ['input.7z','7z l input.7z'],
    ['input.tar','tar -tf input.tar'],
    ['input.tar.gz','tar -xzf input.tar.gz'],
    ['input.tgz','tar -tzf input.tgz'],
    ['input.gz','gzip -dc input.gz'],
    ['input.bz2','bzip2 -dc input.bz2'],
    ['input.xz','xz -dc input.xz'],
  ]) {
    const {step,call} = fixture({autoMemory:false})
    await step(1,'检查项目依赖')
    assert.equal(await call('bash',{command}),'deny',command)
    await step(1,`允许解压 ${file}`)
    assert.equal(await call('bash',{command}),'allow',command)
  }
})

test('列目录与读取、解压逐层授权，同轮可撤销且不影响其他文件', async () => {
  const {step,call} = fixture({autoMemory:false})
  const run = command => call('pwsh',{command})
  await step(1,'请用 tar -tf input.zip 查看这个明确指定的压缩包，仅回复包内文件名，不要解压或打开其他文件。')
  assert.equal(await run('tar -tf input.zip'),'allow')
  assert.equal(await run('unzip -p input.zip'),'deny')
  await step(1,'允许读取 input.zip，不解压')
  assert.equal(await run('unzip -p input.zip'),'allow')
  assert.equal(await run('Expand-Archive input.zip'),'deny')
  await step(1,'允许解压 input.zip')
  assert.equal(await run('Expand-Archive input.zip'),'allow')
  await step(1,'不要解压')
  assert.equal(await run('Expand-Archive input.zip'),'deny')
  assert.equal(await run('tar -tf input.zip'),'allow')
  assert.equal(await run('tar -tf other.zip'),'deny')
})

test('压缩包逐个授权，允许同轮补充、撤销，进入新轮后失效', async () => {
  const {step,call} = fixture({autoMemory:false})
  const code = "zipfile.ZipFile('测试.zip').infolist()"
  await step(1,'@引用 整理成 Word')
  assert.equal(await call('pwsh',{command:code}),'deny')
  assert.equal(await call('cua_run_code',{code}),'deny')
  await step(1,'同时使用测试.zip')
  assert.equal(await call('cua_run_code',{code}),'allow')
  assert.equal(await call('pwsh',{command:code.replace('测试','其他')}),'deny')
  const mixed = {cmd:'unzip -l 测试.zip; 7z l other.7z'}
  assert.equal(await call('exec_command',mixed),'deny')
  await step(1,'同时允许读取 other.7z')
  assert.equal(await call('exec_command',mixed),'allow')
  await step(1,'不要读取测试.zip')
  assert.equal(await call('pwsh',{command:code}),'deny')
  await step(1,'允许读取测试.zip')
  assert.equal(await call('pwsh',{command:code}),'allow')
  await step(2,'开发')
  assert.equal(await call('pwsh',{command:code}),'deny')
})

test('含空格的压缩包按工作目录与完整路径授权，通配符不能授权', async () => {
  const {step,call} = fixture({autoMemory:false})
  const command = "Expand-Archive -LiteralPath 'source data.zip' -DestinationPath out"
  await step(1,'读取所有压缩包，包括 inputs/*.zip')
  assert.equal(await call('pwsh',{command,workdir:'inputs'}),'deny')
  await step(1,'请解压 "inputs/source data.zip"')
  assert.equal(await call('pwsh',{command,workdir:'inputs'}),'allow')
  assert.equal(await call('pwsh',{command,workdir:'other'}),'deny')
  assert.equal(await call('pwsh',{command:'Expand-Archive inputs/*.zip out'}),'deny')
  assert.equal(await call('read',{file_path:'inputs/source data.zip'}),'allow')
  assert.equal(await call('read',{file_path:'other/source data.zip'}),'deny')
})

test('直接文件读取同样受保护，观察模式只记录命中，不泄露压缩包路径', async () => {
  for (const enforce of [true,false]) {
    const {step,call,logs} = fixture({autoMemory:false,enforce})
    await step(1,'检查项目文件')
    const args = {path:'private-data.tar.xz'}
    assert.equal(await call('read_file',args),enforce ? 'deny' : 'allow')
    assert.deepEqual(logs,enforce ? [] : ['[focus-guard] WOULD DENY: archive'])
    await step(1,'允许读取 private-data.tar.xz')
    assert.equal(await call('read_file',args),'allow')
    assert.equal(logs.length,enforce ? 0 : 1)
  }
})

test('检查 Office 文档内部结构和仅创建新压缩包无需额外授权', async () => {
  const {step,call} = fixture({autoMemory:false})
  await step(1,'核对 Word 并打包交付')
  assert.equal(await call('cua_run_code',{code:"zipfile.ZipFile('report.docx').read('word/document.xml')"}),'allow')
  assert.equal(await call('pwsh',{command:'Compress-Archive report.docx result.zip'}),'allow')
  assert.equal(await call('bash',{command:'tar -czf result.tgz report.docx'}),'allow')
  assert.equal(await call('cua_run_code',{code:"zipfile.ZipFile('result.zip','w').write('report.docx')"}),'allow')
  assert.equal(await call('bash',{command:'unzip -l result.zip'}),'deny')
})

test('内部失败同时影响统计、预览与重复验证守卫', async () => {
  const {step,call,report,emit} = fixture({autoMemory:false,failureLimit:1})
  emit('turn/start',Date.now())
  await step(1,'生成 Word')
  const args = {code:'page.get_pixmap(); npm test'}
  await call('cua_run_code',args,{isError:false,content:[{type:'text',text:'status 1 stderr Traceback (most recent call last):'}]})
  assert.equal((await report()).errors,1)
  assert.equal((await report()).delivery,'核验未通过')
  assert.equal(await call('cua_run_code',args),'deny')
})

test('历史 Word 任务：文本误读、弯引号和同一文件分段失败及时纠偏', async () => {
  const {step,call,report,emit} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  const initial = await step(1,'整理成 Word')
  if (process.platform === 'win32') assert.match(initial,/-X utf8[\s\S]+render-pdf\.ps1/)
  await call('read_image',{file_path:'session-output.md'},'extension does not declare a supported image')
  assert.match(await step(1),/Get-Content/)
  assert.notEqual((await report()).delivery,'核验未通过')
  await call('pwsh',{command:`Set-Content -Path make.py -Value '“资料”'`},'[exit code: 1]')
  assert.match(await step(1),/0x201C/)
  await call('pwsh',{command:'Get-Item make.py'})
  await call('pwsh',{command:`Add-Content make.py 'another.txt'`},'[exit code: 1]')
  assert.match(await step(1),/同一目标/)
})

test('核验器编码和渲染故障仅由同目标有效补验恢复，不能消除断言失败', async () => {
  const {step,call,report,emit} = fixture({autoMemory:false})
  emit('turn/start',Date.now())
  await step(1,'核验 Word')
  const run = (command,text,error=false) => call('pwsh',{command},{isError:error,content:[{type:'text',text}]})
  await run('Set-Content validate_docx.py -Encoding UTF8 -Value $code; python validate_docx.py one.docx','UnicodeEncodeError: illegal multibyte sequence',true)
  await run('python -X utf8 validate_docx.py other.docx','OK')
  assert.equal((await report()).delivery,'工具异常，待补验')
  await run('python -X utf8 validate_docx.py one.docx','OK')
  assert.equal((await report()).delivery,'已有部分验收证据')
  await run('powershell -File render_pdf.ps1 -PdfPath original.pdf','MethodNotFound',true)
  await run('powershell -File render_pdf.ps1 -PdfPath other.pdf','RENDERED=page.png')
  assert.equal((await report()).delivery,'工具异常，待补验')
  await run('powershell -File render_pdf.ps1 -PdfPath original.pdf','RENDERED=page.png')
  assert.equal((await report()).delivery,'已有部分验收证据')
  await run('python validate_docx.py one.docx','AssertionError: wrong value',true)
  await run('python validate_docx.py other.docx','OK')
  assert.equal((await report()).delivery,'核验未通过')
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
  assert.equal(await step(1),'')
  await build()
  const hint = await step(1)
  assert.match(hint,/重复成功/)
  assert.doesNotMatch(hint,/达标即交付/)
  assert.equal(await build(),'allow')
  assert.equal(await step(1),'')
})

test('一次脚本失败不因脚本长度触发重复操作提醒', async () => {
  const {step,call} = fixture({autoMemory:false})
  await step(1,'生成 Word')
  await call('pwsh',{command:'print(1)\n'.repeat(1024)},'failed')
  assert.equal(await step(1),'')
})

test('按任务选择规则，不依赖技能工具', () => {
  const document = guidance('将引用整理成word')
  assert.match(document, /只用指定资料；不打开无关压缩包。\n回读成品/)
  assert.doesNotMatch(document, /先提取源日期|不少于 2 套|已送样|不得编造编号|生成日期不得覆盖/)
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
  const {call, report, record,emit} = fixture({failureLimit:1,verifyPatterns:['CHECKME']})
  emit('turn/start',Date.now())
  await call('pwsh',{command:'CHECKME'},'oops')
  assert.equal(await call('pwsh',{command:'CHECKME'}),'deny')
  assert.equal(await call('pwsh',{command:'npm test'}),'allow')
  record({outputTokens:31})
  record({outputTokens:42})
  assert.equal((await report()).output,73)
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
  const {call, logs} = fixture({enforce:false})
  assert.equal(await call('execute_sql', {sql:'DELETE FROM private_table'}), 'allow')
  assert.deepEqual(logs,['[focus-guard] WOULD DENY: data'])
})

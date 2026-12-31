import test from 'node:test'
import assert from 'node:assert/strict'
import { createReview, setTask, recordProgress, finishProgress } from '../progress.js'
import { archiveAllowed } from '../archives.js'
import { risk } from '../policy.js'
import { snapshot, startMonitor } from '../monitor.js'

test('PowerShell 路径及版本演进按需求隔离', () => {
  for (const independent of [true,false]) {
    const {review,run} = task(independent ? '制作三个独立版本' : '制作一幅图')
    let hint
    for (const version of [1,2,3]) {
      const file = `page-v${version}.svg`
      hint = run(`$out = Join-Path (Get-Location) '${file}'\n[IO.File]::WriteAllText($out,$text)\n[xml]$xml = [IO.File]::ReadAllText($out)`,`${file} bytes=300 root=svg duplicates=0`)
    }
    assert.equal(review.revisions ?? 0,independent ? 0 : 2)
    assert.equal(Boolean(hint),!independent)
  }
})

test('只在已知脚本目录识别直接导入 ZipFile 的 Office 只读检查', () => {
  const check = (file,run=true) => archiveAllowed(new Map(),{name:'pwsh',arguments:{command:`$probe = Join-Path (Get-Location) 'check.py'\n$code = @'\nfrom zipfile import ZipFile\npath = Path(__file__).resolve().parent / '${file}'\nwith ZipFile(path) as archive:\n    archive.testzip()\n'@\nSet-Content -LiteralPath $probe -Value $code\n${run ? 'python -X utf8 $probe' : ''}`}},process.cwd())
  assert.equal(check('report.docx'),true)
  assert.equal(check('report.zip'),false)
  assert.equal(check('../report.docx'),false)
  assert.equal(check('report.docx',false),false)
})

test('辅助失败保留错误数，不把未知归因为零，Node 写入识别边界', () => {
  const {review,run} = task('制作数据')
  const report = () => snapshot(startMonitor(0),review,2000)
  recordProgress(review,{name:'read_image',arguments:{file_path:'bad.png'}},'Error: cannot read image: not found',true,null,1000)
  assert.equal(report().auxiliaryErrors,1)
  assert.equal(report().unresolvedChecks,0)
  assert.equal(report().revisions,null)
  const command = `const out = path.join(process.cwd(), 'data.json'); fs.writeFileSync(out, data)`
  run(command,'')
  assert.equal(report().revisions,0)
  assert.equal(risk('pwsh',{command:command.replace('data.json','../data.json')},process.cwd()),'scope')
  const verify = command + '; const check = JSON.parse(fs.readFileSync(out)); if (!check.ok) throw new Error()'
  recordProgress(review,{name:'pwsh',arguments:{command:verify,workdir:process.cwd()}},'path=data.json bytes=12',false,null,1500)
  assert.equal(report().delivery,'已有部分验收证据')
})

function task(request) {
  const review = createReview(1)
  setTask(review,request)
  const run = (command,text) => {
    recordProgress(review,{name:'pwsh',arguments:{command}},text,false,undefined,1000)
    return finishProgress(review)
  }
  const revise = (file,text='Content check: OK') => run(`Set-Content '${file}' $data; Get-Content '${file}'`,text)
  return {review,run,revise}
}

test('仅 PowerShell 的失败 Here-Document 提醒终端语法', () => {
  for (const name of ['pwsh','bash']) {
    const review = createReview(1)
    recordProgress(review,{name,arguments:{command:`python - <<'PY'\nprint(1)\nPY`}},'[exit code: 1]',true,undefined,1000)
    assert.equal(finishProgress(review).includes('Here-String'),name === 'pwsh')
  }
})

test('同一产物核验后修订只提醒一次，跨文件不累计', () => {
  for (const file of ['app.js','site.html','数据.csv','report.md','image.svg']) {
    const {revise,review} = task('制作成品')
    assert.equal(revise(file),'')
    assert.equal(revise('other.txt'),'')
    assert.equal(revise(file),'')
    assert.match(revise(file),/补齐必交项/)
    assert.equal(revise(file),'')
    assert.equal(review.revisions,3)
  }
})

test('跨目标、前置检查、未验证以及用户指定精修不催交付', () => {
  const {run,review} = task('制作成品')
  for (let index=0;index<4;index++) {
    assert.equal(run(`Get-Content 'a.json'; Set-Content 'a.json' $data`,'JSON parse: OK'),'')
    assert.equal(run(`Set-Content 'a.json' $data; Get-Content 'b.json'`,'JSON parse: OK'),'')
  }
  assert.ok(!review.hasEvidence)
  const {revise} = task('持续精修')
  for (let index=0;index<4;index++) assert.equal(revise('site.html'),'')
})

test('自定义失败按文件和检查项隔离，修改后回读才能解除', () => {
  const {revise,review} = task('设计网页')
  revise('index.html',`duplicate ids: ['column'] | unresolved refs: []`)
  revise('other.html','duplicate ids: []')
  assert.equal(review.defects.size,1)
  assert.equal(revise('index.html','layout check: OK'),'')
  assert.equal(review.defects.size,1)
  revise('index.html','duplicate ids: []')
  assert.equal(review.defects.size,0)
  assert.ok(review.hasEvidence)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { risk } from '../policy.js'
import { watchWrites } from '../revisions.js'
import { createReview, recordProgress, setTask, finishProgress, verification } from '../progress.js'

test('大屏仅关联同版实际查看的截图，不把预览当业务验收', () => {
  const review = createReview(1)
  setTask(review,'制作大屏')
  const run = (command,output='') => {
    const exec = /^\w+\.png$/.test(command) ? {name:'read_image',arguments:{file_path:command}} : {name:'pwsh',arguments:{command}}
    recordProgress(review,exec,output,false,undefined,1000)
    return finishProgress(review)
  }
  const write = `Set-Content 'dashboard.html' $body`
  const preview = () => run(`Get-Content 'dashboard.html'; chrome --screenshot=screen.png`,'420 bytes written to file screen.png')
  run(write)
  preview()
  run('other.png')
  run(write)
  run('screen.png')
  assert.equal(review.previewChecks,undefined)
  for (let round=1;round<=3;round++) {
    run(write)
    preview()
    assert.equal(run('screen.png').includes('多次修改'),round===3)
  }
  assert.equal(review.previewChecks,3)
  assert.ok(!review.verified)
})

test('Java 业务断言和数据核对区别于单纯编译和自由文本', () => {
  for (const [command,expected] of [['javac Sales.java',false],['java -ea Sales',true],['python -c "assert total == 600"',true]]) {
    const review = createReview(1)
    const exec = {name:'pwsh',arguments:{command}}
    recordProgress(review,exec,'business checks: 3 passed',false,verification(exec),1000)
    assert.equal(Boolean(review.verified),expected)
  }
})

test('不为清理文件终止共享进程，超长命令保护仅用于 headless', () => {
  for (const command of ['Stop-Process -Id $pid -Force','taskkill /F /IM wps.exe','Get-Process | Stop-Process']) {
    assert.equal(risk('pwsh',{command},process.cwd()),'process')
  }
  const command = 'x'.repeat(28001)
  assert.equal(risk('pwsh',{command},process.cwd()),undefined)
  if (process.platform === 'win32') assert.equal(risk('pwsh',{command},process.cwd(),{headless:true}),'length')
})

test('大屏浏览器退出正常但 DOM 断言失败，复测通过才解除', () => {
  const review = createReview(1)
  const exec = {name:'pwsh',arguments:{command:'chrome --dump-dom index.html'}}
  for (const status of ['fail: overflow','pass']) {
    recordProgress(review,exec,`<body data-test="${status}">`,false,null,1000)
    assert.equal(review.defects.size,status === 'pass' ? 0 : 1)
  }
  assert.ok(review.verified)
})

test('工作区相对源路径与绝对截图路径关联，多页预览整组只计一次', () => {
  const review = createReview(1)
  review.environment = process.cwd()
  setTask(review,'制作大屏和 Word 文档')
  const run = (command,out='') => recordProgress(review,{name:'pwsh',arguments:{command}},out,false,null,2000)
  const read = file => recordProgress(review,{name:'read_image',arguments:{file_path:path.resolve(file)}},'',false,null,3000)
  run(`Set-Content 'screen.html' $body`)
  run(`$url=(Resolve-Path 'screen.html').Path; chrome --screenshot=screen.png $url`,`800 bytes written to file ${path.resolve('screen.png')}`)
  read('screen.png')
  assert.equal(review.previewChecks,1)
  assert.equal(review.firstVerified,3000)
  run('python build.py',`SAVED ${path.resolve('report.docx')} 11234`)
  run(`$src='report.docx'; $doc.SaveAs('preview.pdf',17)`,`${path.resolve('preview.pdf')} 12345`)
  run(`render-pdf.ps1 -PdfPath 'preview.pdf'`,'RENDERED=page1.png\nRENDERED=page2.png')
  read('page1.png')
  read('page1.png')
  assert.equal(review.previewChecks,1)
  read('page2.png')
  assert.equal(review.previewChecks,2)
})

test('对账回读须同时确认源文件和数据结果', () => {
  for (const unchanged of [true,false]) {
    const review = createReview(1)
    const exec = {name:'pwsh',arguments:{command:'assert readback_total == net_total'}}
    recordProgress(review,exec,`summary_rows=2\nnet_total=180.31\nsource_unchanged=${unchanged}`,false,null,1000)
    assert.equal(Boolean(review.verified),unchanged)
  }
})

test('实际文件变化区分无变化、追加和重新写入', () => {
  const root = mkdtempSync(path.join(tmpdir(),'mp-write-'))
  const file = path.join(root,'test.svg')
  const review = createReview(1)
  try {
    for (const command of ["Set-Content 'test.svg' data","Add-Content 'test.svg' more-content","$path=(Resolve-Path 'test.svg').Path; Set-Content $path new"]) {
      const exec = {name:'pwsh',arguments:{command}}
      const changes = watchWrites(exec,command,root)
      assert.equal(changes(),undefined)
      writeFileSync(file,command)
      assert.equal(changes(),'test.svg')
      recordProgress(review,exec,'',false,null,1000,null,changes())
    }
    assert.equal(review.observedWrites,3)
    assert.equal(review.fragments,1)
    assert.equal(review.revisions,1)
  } finally {
    unlinkSync(file)
    rmdirSync(root)
  }
})

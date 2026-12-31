import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createReview, recordProgress, setTask } from '../progress.js'
import { watchDependencies } from '../dependencies.js'

test('无 Shell 输出也能关联已查看的渲染；拒绝被替换的截图或源文件', () => {
  for (const replace of ['screen.png','page.html',null]) {
    const root = mkdtempSync(path.join(tmpdir(),'mp-dependency-'))
    const review = createReview(1)
    review.environment = root
    setTask(review,'前端大屏')
    const invoke = (name,args,file) => {
      const exec = {name,arguments:args}
      const observe = watchDependencies(exec,args.command ?? '',root)
      if (file) writeFileSync(path.join(root,file),'sample')
      recordProgress(review,exec,'',false,null,1000,null,file,observe())
    }
    try {
      invoke('write',{file_path:'page.html'},'page.html')
      invoke('pwsh',{command:'chrome --screenshot=screen.png page.html'},'screen.png')
      if (replace) writeFileSync(path.join(root,replace),'changed outside')
      invoke('read_image',{file_path:path.join(root,'screen.png')})
      assert.equal(review.previewChecks ?? 0,replace ? 0 : 1)
      assert.equal(review.firstCandidate,replace ? undefined : 1000)
    } finally {
      for (const file of ['page.html','screen.png']) unlinkSync(path.join(root,file))
      rmdirSync(root)
    }
  }
})

test('渲染故障仅同版成功读图后恢复，不消除独立缺陷', () => {
  const review = createReview(1)
  review.environment = process.cwd()
  setTask(review,'制作 SVG')
  const call = (command,error=false) => recordProgress(review,{name:'pwsh',arguments:{command}},'',error,null,1000)
  call("Set-Content 'chart.svg' $chart")
  call('chrome --screenshot=first.png chart.svg',true)
  assert.equal(review.interruptions.size,1)
  review.defects.add('unrelated')
  call('chrome --screenshot=next.png chart.svg')
  recordProgress(review,{name:'read_image',arguments:{file_path:'next.png'}},'',false,null,2000)
  assert.equal(review.interruptions.size,0)
  assert.deepEqual([...review.defects],['unrelated'])
})

test('缺陷优先于可选修订，只有同项复验能恢复', () => {
  const review = createReview(1)
  const run = (command,text) => recordProgress(review,{name:'pwsh',arguments:{command}},text,false,null,1000)
  run("Set-Content 'test.json' $data",'')
  run("Get-Content 'test.json'",'schema errors: 1')
  run("Set-Content 'test.json' $fixed",'')
  assert.equal(review.repairs,1)
  assert.equal(review.firstCandidate,undefined)
  run("Get-Content 'test.json'",'schema errors: 0')
  assert.equal(review.firstCandidate,1000)
  run("Set-Content 'test.json' $polished",'')
  assert.equal(review.refinements,1)
})

test('同一个核验器换命令复验仅解除相同文档失败', () => {
  const review = createReview(1)
  review.environment = process.cwd()
  const run = (file,error) => {
    const command = `$dir='work'; $out='${file}'\n& $py -X utf8 (Join-Path $dir 'check.py') ${error ? "'one.docx'" : '$out'}`
    recordProgress(review,{name:'pwsh',arguments:{command}},error ? 'AssertionError' : '',error,null,1000)
  }
  run('one.docx',true)
  run('two.docx',false)
  assert.equal(review.defects.size,1)
  run('one.docx',false)
  assert.equal(review.defects.size,0)
})

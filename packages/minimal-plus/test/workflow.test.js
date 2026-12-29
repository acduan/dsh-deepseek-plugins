import test from 'node:test'
import assert from 'node:assert/strict'
import { documentStep } from '../workflow.js'
import { createReview, recordProgress } from '../progress.js'
import { collectEvidence } from '../experience.js'

test('跨调用跟踪同一版本，重存失效，预览不能替代核验', () => {
  const review = createReview(1)
  const step = (command,output='') => documentStep(review,{},command,output,false)
  step('build','saved: work/file.docx 42905')
  step('verify','required_checked 93 missing 0')
  step('ExportAsFixedFormat')
  step('ExportAsFixedFormat')
  assert.deepEqual(review.revision,{check:'必备项无缺失',rendered:true})
  step('build','saved: work/file.docx 42906')
  assert.deepEqual(review.revision,{})
  step("verify 'other/file.docx'",'body_equal=True')
  assert.deepEqual(review.revision,{})
  step('ExportAsFixedFormat')
  assert.deepEqual(review.revision,{rendered:true})
  step('verify','required_checked 93 missing 1')
  assert.equal(review.revision.check,'核对未通过')
})

test('Word COM 不推断软件品牌，成功需要非空导出证据', () => {
  const command = 'Word.Application ExportAsFixedFormat($pdf,17)'
  for (const [output,accepted] of [['exported: True\n330991',true],['exported: True\n0',false],['pages: 3',false],['exported: False\npdf size 123',false]]) {
    const results = new Map()
    collectEvidence(results, command, output)
    assert.equal(results.has('wordCom'),accepted)
    assert.equal(results.has('wps'),false)
  }
})

test('构建证据按变更清空，不替代测试通过', () => {
  const review = createReview(1)
  recordProgress(review,{name:'edit'},'',false,null,2000)
  recordProgress(review,{name:'pwsh',arguments:{command:'mvn test'}},'BUILD SUCCESS',false,'test',5000)
  recordProgress(review,{name:'pwsh',arguments:{command:'npm run build'}},'built in 5s',false,'build',6000)
  assert.equal(review.hasEvidence,true)
  assert.equal(review.verified,false)
  assert.equal(review.seen.size,2)
  recordProgress(review,{name:'apply_patch'},'',false,null,7000)
  assert.equal(review.seen.size,0)
  assert.equal(review.hasEvidence,false)
})

test('仅将已写入脚本与当前轮次同路径执行的核验结果关联', () => {
  const review = createReview(1)
  const write = "const wd = path.join(process.cwd(),'work'); const verify = `from docx import Document\ndoc=Document(file)`; await fs.writeFile(path.join(wd,'verify.py'), verify, 'utf8');"
  const command = "$wd = Join-Path (Get-Location) 'work'; Push-Location $wd; & $python verify.py; Pop-Location"
  const output = '{"open_ok":true,"body_text_equal":true}'
  assert.ok(documentStep(review,{},write,'written',false).writeOnly)
  assert.equal(documentStep(review,{},'python other/verify.py',output,false),undefined)
  assert.equal(documentStep(createReview(2),{},command,output,false),undefined)
  assert.equal(documentStep(review,{},command,output,true),undefined)
  const linked = documentStep(review,{},command,output,false)
  const results = new Map()
  collectEvidence(results,command,output,false,linked)
  assert.equal(results.get('docx'),true)
  documentStep(review,{},"fs.writeFile('work/verify.py','print(0)')",'written',false)
  assert.equal(documentStep(review,{},command,output,false).docx,false)
})

test('单纯写入脚本不计作渲染，执行失败不累计', () => {
  const review = createReview(1)
  const write = "await fs.writeFile('preview.py', 'fitz.open(file); page.get_pixmap()')"
  documentStep(review,{},write,'render script written',false)
  documentStep(review,{},'python preview.py','failed',true)
  assert.equal(review.revision,undefined)
  documentStep(review,{},'python preview.py','pages 2',false)
  assert.equal(review.revision.rendered,true)
})

test('WPS 导出接受非零 PDF 产物证据，拒绝空文件与明确失败', () => {
  for (const [output,expected] of [['pdf exists: True size: 223158',true],['pages=3\npdf size 223153',true],['pdf size 0',false],['pdf exists: False size: 123',false],['ERR: failed\npdf size 42',false]]) {
    const results = new Map()
    collectEvidence(results,'KWPS.Application ExportAsFixedFormat',output,false)
    assert.equal(results.has('wps'),expected,output)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { risk } from '../policy.js'
import { archiveAllowed } from '../archives.js'
import { writesArtifact } from '../workflow.js'

const root = process.cwd()
const check = command => risk('pwsh',{command},root)

test('通用 Python 路径：代码、数据和图像按同一工作区检查', () => {
  for (const [file,write] of [['app.js','out.write_text(code)'],['data.csv','df.to_csv(out)'],['out.png','img.save(out)'],['file.txt',`with open(out, 'w') as stream:`]]) {
    const script = folder => `base = os.path.join(os.getcwd(), '${folder}')\nout = os.path.join(base, '${file}')\n${write}`
    assert.equal(check(script('output')),undefined)
    assert.equal(check(script('..')),'scope')
    assert.equal(check(script('.git')),'protected')
    assert.ok(writesArtifact(script('output')))
  }
  assert.equal(check(`base = Path.cwd() / '..'\nout = base / 'code.py'\nout.write_text(code)`),'scope')
  assert.equal(writesArtifact('buf = BytesIO()\nimg.save(buf)'),false)
  assert.equal(writesArtifact('def export():\n    doc.save(out)'),false)
})

test('多级路径不授予普通压缩包、未知路径或重新绑定的变量读取权', () => {
  const run = (file,extra='') => archiveAllowed(new Map(),{name:'pwsh',arguments:{command:`base = os.path.join(os.getcwd(), 'probe')\noutput = os.path.join(base, ${file})\n${extra}\nwith zipfile.ZipFile(output) as archive:\n    archive.testzip()`}},root)
  assert.equal(run(`'probe.docx'`),true)
  assert.equal(run(`'probe.zip'`),false)
  assert.equal(run(`'../../probe.docx'`),false)
  assert.equal(run('unknown'),false)
  assert.equal(run(`'probe.docx'`,'output = other'),false)
})

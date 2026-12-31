import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import path from 'node:path'
import { watchDependencies } from '../dependencies.js'
import { createReview, recordProgress, setTask, verification } from '../progress.js'

const cwd = mkdtempSync(path.join(tmpdir(),'minimal-plus-bench-'))
const python = process.env.BENCH_PYTHON ?? path.join(homedir(),'.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe')
const chrome = process.env.BENCH_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const run = (program,args) => execFileSync(program,args,{cwd,windowsHide:true,encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']})
const file = name => path.join(cwd,name)
const write = (name,text) => writeFileSync(file(name),text)
const browser = ['--headless=new','--disable-gpu','--no-first-run',`--user-data-dir=${file('chrome')}`]
console.log(cwd)

function exercise(name,request,execute) {
  const review = createReview(1)
  review.environment = cwd
  setTask(review,request)
  const tool = (exec,action) => {
    const script = exec.arguments.command ?? ''
    const observe = watchDependencies(exec,script,cwd)
    const text = action() ?? ''
    const files = observe()
    const changed = [...files.values()].filter(entry=>entry.changed)
    recordProgress(review,exec,text,false,verification(exec),Date.now(),null,changed.length===1 ? changed[0].file : undefined,files)
  }
  const shell = (command,action) => tool({name:'pwsh',arguments:{command}},action)
  const create = (filename,content) => tool({name:'write',arguments:{file_path:filename}},()=>write(filename,content))
  execute({shell,create,tool,review})
  assert.equal(review.defects.size,0)
  assert.ok(review.trackedWrites > 0)
  console.log(`${name}: PASS`)
}

exercise('Java','Java 订单满减',({create,shell,review})=>{
  create('Pricing.java',`class Pricing {
    static long net(long amount) { if(amount<0) throw new IllegalArgumentException(); return amount-(amount>=20000?3000:amount>=10000?1000:0); }
    public static void main(String[] args) {
      try {net(-1); throw new AssertionError();} catch(IllegalArgumentException expected) {}
      assert net(0)==0 && net(9999)==9999 && net(10000)==9000 && net(19999)==18999 && net(20000)==17000 && net(20001)==17001;
    }
  }`)
  shell('javac Pricing.java',()=>run('javac',['Pricing.java']))
  assert.ok(!review.hasEvidence)
  shell('java -ea Pricing',()=>run('java',['-ea','Pricing']))
  assert.ok(review.hasEvidence)
})

exercise('Data','CSV 对账',({shell})=>{
  const input = 'id,region,status,amount\n1,East,paid,0.10\n2,East,paid,0.20\n2,East,paid,0.20\n3,West,paid,200.00\n4,West,refund,19.99\n5,East,cancel,99.00\n6,West,paid,\n'
  write('orders.csv',input)
  const code = `import csv, decimal, collections
seen=set(); totals=collections.defaultdict(decimal.Decimal)
for row in csv.DictReader(open('orders.csv')):
    if row['id'] in seen or not row['amount'] or row['status']=='cancel': continue
    seen.add(row['id']); totals[row['region']]+=decimal.Decimal(row['amount'])*(-1 if row['status']=='refund' else 1)
with open('summary.csv','w',newline='') as output: csv.writer(output).writerows(sorted(totals.items()))
assert list(csv.reader(open('summary.csv')))==[['East','0.30'],['West','180.01']]`
  shell(code,()=>run(python,['-X','utf8','-c',code]))
  assert.equal(readFileSync(file('orders.csv'),'utf8'),input)
})

exercise('Office','Word 表格与分页',({shell})=>{
  const code = `from docx import Document
doc=Document(); doc.add_heading('对账',0); table=doc.add_table(rows=1,cols=2); table.cell(0,0).text='金额'; table.cell(0,1).text='180.31'
doc.add_page_break(); doc.add_paragraph('资料说明')
doc.save('result.docx')
check=Document('result.docx')
assert check.tables[0].cell(0,1).text=='180.31' and check.paragraphs[-1].text=='资料说明'`
  shell(code,()=>run(python,['-X','utf8','-c',code]))
})

for (const dashboard of [false,true]) exercise(dashboard?'Dashboard':'Frontend',dashboard?'订单大屏':'前端表单',({shell,create,review})=>{
  const name = dashboard?'dashboard.html':'form.html'
  const body = dashboard ? `<output></output><script>const totals=[215,135,80,0];for(const value of totals){const button=document.createElement('button');document.body.append(button);button.onclick=()=>document.querySelector('output').textContent=value||'暂无数据';button.click();if(document.querySelector('output').textContent!==String(value||'暂无数据'))throw Error()}</script>` : `<input type=email required><script>const input=document.querySelector('input');input.value='bad';if(input.checkValidity())throw Error();input.value='a@example.org';if(!input.checkValidity())throw Error()</script>`
  create(name,`<!doctype html><meta charset=utf-8><body data-test="fail">${body}<script>if(document.documentElement.scrollWidth<=innerWidth)document.body.dataset.test='pass'</script>`)
  for(const width of [390,1280]) shell(`chrome --dump-dom ${name}`,()=>{
    const html=run(chrome,[...browser,`--window-size=${width},720`,'--dump-dom',new URL(name,`file:///${cwd.replaceAll('\\','/')}/`).href])
    assert.match(html,/<body data-test="pass"/)
    return html
  })
  assert.ok(review.verified)
})

exercise('SVG','生成 SVG',({shell,create,tool,review})=>{
  create('chart.svg','<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><circle cx="100" cy="80" r="50"/></svg>')
  shell('chrome --screenshot=chart.png chart.svg',()=>{
    run(chrome,[...browser,'--window-size=640,480',`--screenshot=${file('chart.png')}`,`file:///${file('chart.svg').replaceAll('\\','/')}`])
  })
  tool({name:'read_image',arguments:{file_path:'chart.png'}},()=>{
    assert.equal(readFileSync(file('chart.png')).toString('ascii',1,4),'PNG')
  })
  assert.equal(review.previewChecks,1)
})

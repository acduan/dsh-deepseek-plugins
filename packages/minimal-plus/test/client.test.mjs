import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

function fixture(browser = {}) {
  let listener
  const notices = []
  const scope = {
    get(service) {
      assert.equal(service, 'conversation')
      return { input: { for(target) {
        assert.equal(target, scope)
        return { notify: (...args) => notices.push(args) }
      } } }
    },
  }
  const ctx = {
    sessions: { scope: id => id === 'current' ? scope : undefined },
    on(event, handler) {
      assert.equal(event, 'command/executed')
      listener = handler
    },
  }
  const loader = { load: module => module.factory().apply(ctx) }
  runInNewContext(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), {
    document:browser.document, fetch:browser.fetch, AbortController, clearTimeout, setTimeout,
    ResizeObserver:class { observe() {} disconnect() {} },
    window: { innerWidth:800, innerHeight:600, ...browser.window, __ModuleLoader__: loader },
  })
  return { listener, notices }
}

test('init results reach the input without a chat message', () => {
  const { listener, notices } = fixture()
  listener('current', 'init', { kind: 'success', text: '已生成' })
  listener('current', 'init', { kind: 'error', text: '文件已存在' })
  assert.deepEqual(notices, [['info', '/init · 已生成'], ['error', '/init · 文件已存在']])
})

test('monitor replaces itself, consumes Escape and supports close without input notices', () => {
  const panels = new Set()
  const keys = new EventTarget()
  const {listener, notices} = fixture({
    fetch:()=>new Promise(()=>{}),
    window: {addEventListener:keys.addEventListener.bind(keys), removeEventListener:keys.removeEventListener.bind(keys)},
    document: {
      body:{append:host => panels.add(host)},
      createElement:() => ({
        style:{},
        getBoundingClientRect:() => ({left:450,top:64,width:334,height:200.25}),
        setAttribute() {}, remove() { panels.delete(this) },
        attachShadow() {
          this.close = {}
          this.header = {setPointerCapture() {}}
          return {
            querySelector:selector => selector === 'header' ? this.header : ({classList:{toggle() {}}, replaceChildren:report => { this.report = report.textContent }}),
            querySelectorAll:() => [{},this.close],
          }
        },
      }),
    },
  })
  const send = text => listener('current','delivery-monitor',{kind:'success',text})
  send('初次')
  send('刷新')
  assert.equal(panels.size,1)
  const [panel] = panels
  const pointer = {isPrimary:true,button:0,pointerId:1,clientX:460,clientY:74,target:{closest:() => null}}
  panel.header.onpointerdown(pointer)
  panel.header.onpointermove({...pointer,clientX:100,clientY:120})
  assert.equal(panel.style.left,'90px')
  assert.equal(panel.style.top,'110px')
  panel.header.onlostpointercapture()
  panel.header.onpointermove(pointer)
  assert.equal(panel.style.left,'90px')
  const escape = () => keys.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key:'Escape'}))
  assert.equal(escape(),false)
  assert.equal(panels.size,0)
  send('打开')
  ;[...panels][0].close.onclick()
  assert.equal(panels.size,0)
  assert.equal(escape(),true)
  assert.deepEqual(notices,[])
})

test('实时面板优先展示证据状态和实测值，缺失的输出不显示为零', async context => {
  const cells = {}
  const buttons = [{},{}]
  const root = {
    querySelector:selector => cells[selector] ??= {classList:{toggle() {}},replaceChildren(...children) { this.children = children }},
    querySelectorAll:() => buttons,
  }
  const {listener} = fixture({
    window:{addEventListener() {},removeEventListener() {}},
    document:{
      body:{append() {}},
      createElement:() => ({setAttribute() {},remove() {},attachShadow:()=>root,append(...children) { this.children = children }}),
    },
    fetch:async () => ({ok:true,json:async () => ({
      phase:'验证',elapsed:65,responses:1,missing:1,delivery:'已变更，待核验',purpose:'内容核验',idle:2,
      output:0,peak:0,calls:1,errors:0,validations:1,phases:{准备:0},
    })}),
  })
  listener('current','delivery-monitor',{kind:'success',text:'test-key'})
  context.after(()=>buttons[1].onclick())
  await new Promise(resolve=>setImmediate(resolve))
  assert.match(cells['#delivery'].textContent,/已变更，待核验/)
  assert.match(cells['#purpose'].textContent,/内容核验.*2 轮/)
  assert.match(cells['#coverage'].textContent,/1 次响应未报告输出/)
  const values = Object.fromEntries(cells.dl.children.map(cell=>cell.children.map(item=>item.textContent)))
  assert.equal(values['已用时间'],'1:05')
  assert.equal(values['输出 Token'],'—')
  assert.equal(values['准备输出 · 推断'],'—')
  assert.doesNotMatch(root.innerHTML+Object.keys(values).join(' '),/预算|执行模式|<progress/)
})

test('ignore unrelated commands and closed sessions', () => {
  const { listener, notices } = fixture()
  listener('closed', 'init', { kind: 'success', text: '已生成' })
  listener('current', 'compact', { kind: 'success', text: 'OK' })
  listener('current', 'delivery-status', { kind: 'success', text: 'OK' })
  listener('current', 'delivery-benefit', { kind: 'success', text: 'OK' })
  assert.deepEqual(notices, [])
})

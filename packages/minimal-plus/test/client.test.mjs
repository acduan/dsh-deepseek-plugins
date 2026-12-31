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
    document:browser.document, AbortController, clearTimeout, setTimeout, fetch:browser.fetch,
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

test('monitor renders only current-turn essentials and hides the key', async () => {
  let cells
  const keys = new EventTarget()
  const close = {}
  const elements = new Map()
  function find(selector) {
    if (!elements.has(selector)) elements.set(selector,{style:{},classList:{toggle() {}},replaceChildren(...items) {cells=items}})
    return elements.get(selector)
  }
  const {listener} = fixture({
    window:{addEventListener:keys.addEventListener.bind(keys),removeEventListener:keys.removeEventListener.bind(keys)},
    fetch:async () => Response.json({elapsed:42,output:88,total:120,missing:0,responses:1,calls:3,errors:1}),
    document:{body:{append() {}},createElement:()=>({
      setAttribute() {},remove() {},append(...items) {this.items=items},
      attachShadow:()=>({querySelector:find,querySelectorAll:()=>[{},close]}),
    })},
  })
  listener('current','delivery-monitor',{kind:'success',text:'private-key'})
  try {
    await new Promise(resolve=>setImmediate(resolve))
    assert.deepEqual(cells.map(cell=>cell.items[1].textContent),['0:42','—','3 / 1','—','88','120'])
  } finally { close.onclick() }
})

test('monitor replaces the previous panel and supports drag, Escape and close', () => {
  const panels = new Set()
  const keys = new EventTarget()
  const {listener, notices} = fixture({
    window: {addEventListener:keys.addEventListener.bind(keys), removeEventListener:keys.removeEventListener.bind(keys)},
    document: {
      hidden:true,
      body:{append:host => panels.add(host)},
      createElement:() => ({
        style:{},
        getBoundingClientRect:() => ({left:450,top:64,width:334,height:200.25}),
        setAttribute() {}, remove() { panels.delete(this) },
        attachShadow() {
          this.close = {}
          this.header = {setPointerCapture() {}}
          return {
            querySelector:selector => selector === 'header' ? this.header : {},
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
  send('重新打开')
  ;[...panels][0].close.onclick()
  assert.equal(panels.size,0)
  assert.equal(escape(),true)
  assert.deepEqual(notices,[])
})

test('ignore unrelated commands and closed sessions', () => {
  const { listener, notices } = fixture()
  listener('closed', 'init', { kind: 'success', text: '已生成' })
  listener('current', 'compact', { kind: 'success', text: 'OK' })
  for (const name of ['delivery-status','delivery-benefit']) listener('current',name,{kind:'success',text:'旧命令'})
  assert.deepEqual(notices, [])
})

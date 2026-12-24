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
    document:browser.document, AbortController, clearTimeout,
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

test('reports replace each other, consume Escape and support close without input notices', () => {
  const panels = new Set()
  const keys = new EventTarget()
  const {listener, notices} = fixture({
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
  const send = text => listener('current','delivery-status',{kind:'success',text})
  send('初次')
  send('刷新')
  assert.equal(panels.size,1)
  assert.equal([...panels][0].report,'刷新')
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
  listener('current','delivery-benefit',{kind:'success',text:'收益'})
  assert.equal([...panels][0].report,'收益')
  ;[...panels][0].close.onclick()
  assert.equal(panels.size,0)
  assert.equal(escape(),true)
  assert.deepEqual(notices,[])
})

test('ignore unrelated commands and closed sessions', () => {
  const { listener, notices } = fixture()
  listener('closed', 'init', { kind: 'success', text: '已生成' })
  listener('current', 'compact', { kind: 'success', text: 'OK' })
  assert.deepEqual(notices, [])
})

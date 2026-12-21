import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

function fixture() {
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
  runInNewContext(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), { window: { __ModuleLoader__: loader } })
  return { listener, notices }
}

test('command results reach the input without a chat message', () => {
  const { listener, notices } = fixture()
  listener('current', 'init', { kind: 'success', text: '已生成' })
  listener('current', 'init', { kind: 'error', text: '文件已存在' })
  listener('current', 'delivery-status', { kind: 'success', text: '已启用' })
  assert.deepEqual(notices, [['info', '/init · 已生成'], ['error', '/init · 文件已存在'], ['info', '/delivery-status · 已启用']])
})

test('ignore unrelated commands and closed sessions', () => {
  const { listener, notices } = fixture()
  listener('closed', 'init', { kind: 'success', text: '已生成' })
  listener('current', 'compact', { kind: 'success', text: 'OK' })
  assert.deepEqual(notices, [])
})

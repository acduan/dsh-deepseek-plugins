import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
let entry
vm.runInNewContext(source, {
  window: { __ModuleLoader__: { load(value) { entry = value } } },
  console,
})
const reactStub = {
  createElement: () => null,
  memo: component => component,
  useMemo: factory => factory(),
  useEffect: () => {},
  useRef: initial => ({ current: initial }),
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
}
const plugin = entry.factory(() => reactStub)
const api = entry.factory.test
const plain = value => JSON.parse(JSON.stringify(value))

test('manifest declares a Claude-style trajectory bundle and display resources', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.equal(manifest.name, '@local/dsh-claude-style-trajectory')
  assert.equal(manifest.version, '1.2.0')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'locale/*.json', 'icon.svg', 'README.md']) {
    assert.ok(manifest.files.includes(required), `missing files entry ${required}`)
  }
  const zh = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'zh.json'), 'utf8'))
  const en = JSON.parse(fs.readFileSync(path.join(root, 'locale', 'en.json'), 'utf8'))
  assert.equal(zh.meta.title, 'Claude风格会话轨迹')
  assert.equal(en.meta.title, 'Claude-style session trajectory')
  assert.ok(zh.meta.description.includes('Editing'))
  assert.ok(en.meta.description.includes('Editing'))
})

test('translation keys exist in Chinese and English', () => {
  const used = [...source.matchAll(/\bt\('([^']+)'/g)].map(match => match[1])
  const { zh, en } = api.messages
  for (const key of new Set(used)) {
    assert.equal(typeof zh[key], 'string', `missing zh key: ${key}`)
    assert.equal(typeof en[key], 'string', `missing en key: ${key}`)
  }
})

test('duration formatting follows compact Claude Code style', () => {
  assert.equal(api.formatElapsed(0), '0s')
  assert.equal(api.formatElapsed(4), '4s')
  assert.equal(api.formatElapsed(60), '1m')
  assert.equal(api.formatElapsed(65), '1m 5s')
  assert.equal(api.formatElapsed(3600), '1h')
  assert.equal(api.formatElapsed(3900), '1h 5m')
})

test('running and completed thought labels match the Claude Code status line', () => {
  assert.deepEqual(plain(api.thoughtInfo('running', 400)), { kind: 'running', seconds: 0, base: 'Thinking...' })
  assert.deepEqual(plain(api.thoughtInfo('running', 12_900)), { kind: 'running', seconds: 12, base: 'Thinking... 12s' })
  assert.deepEqual(plain(api.thoughtInfo('running', 65_000)), { kind: 'running', seconds: 65, base: 'Thinking... 1m 5s' })
  assert.deepEqual(plain(api.thoughtInfo('done', 1_600)), { kind: 'done', seconds: 2, base: 'Thought for 2s' })
  assert.deepEqual(plain(api.thoughtInfo('done', 4_000)), { kind: 'done', seconds: 4, base: 'Thought for 4s' })
  assert.deepEqual(plain(api.thoughtInfo('done', 65_000)), { kind: 'done', seconds: 65, base: 'Thought for 1m 5s' })
  assert.deepEqual(plain(api.thoughtInfo('done', null)), { kind: 'done', seconds: null, base: 'Thought for a while' })
  assert.equal(api.thoughtInfo('done', Number.NaN).base, 'Thought for a while')
})

test('tool rows use Claude verbs and keep the host summary', () => {
  assert.deepEqual(plain(api.toolPresentation('bash', 'ok')), { mode: 'summary', label: 'Ran command' })
  assert.deepEqual(plain(api.toolPresentation('bash', 'running')), { mode: 'summary', label: 'Running command' })
  assert.deepEqual(plain(api.toolPresentation('edit', 'running')), { mode: 'label', label: 'Editing' })
  assert.deepEqual(plain(api.toolPresentation('edit', 'ok')), { mode: 'label', label: 'Edited' })
  assert.deepEqual(plain(api.toolPresentation('write', 'ok')), { mode: 'label', label: 'Created' })
  assert.deepEqual(plain(api.toolPresentation('grep', 'error')), { mode: 'label', label: 'Searching' })
  assert.deepEqual(plain(api.toolPresentation('read', 'ok')), { mode: 'label', label: 'Read' })
  assert.deepEqual(plain(api.toolPresentation('skill', 'ok')), { mode: 'label', label: 'Ran skill' })
  assert.deepEqual(plain(api.toolPresentation('unknown_tool', 'ok')), { mode: 'keep', label: '' })
})

test('group titles track the live activity and file name', () => {
  assert.equal(api.groupLabel({ closed: false, summary: {} }), 'Thinking')
  assert.equal(api.groupLabel({
    closed: false,
    summary: { running: 'edit', runningDetail: 'E:\\ai_workspace\\build_docx.js' },
  }), 'Editing build_docx.js')
  assert.equal(api.groupLabel({
    closed: false,
    summary: { running: 'search', runningDetail: 'session-a56081e7' },
  }), 'Searching')
  assert.equal(api.groupLabel({
    closed: false,
    summary: { running: 'commands', runningDetail: 'List the working directory' },
  }), 'Running command')
  assert.equal(api.groupLabel({
    closed: true,
    summary: { counts: [{ kind: 'read', count: 2 }, { kind: 'edit', count: 1 }] },
  }), 'Worked for')
  assert.equal(api.groupLabel({
    closed: true,
    summary: { counts: [] },
  }), 'Thought for')
  assert.equal(api.groupLabel({
    closed: true,
    summary: { counts: [{ kind: 'context', count: 2 }] },
  }), 'Loaded context')
  assert.equal(api.basename('C:\\work\\src\\index.ts'), 'index.ts')
  assert.equal(api.basename('/home/me/report.pdf'), 'report.pdf')
  assert.equal(api.basename('plain.js'), 'plain.js')
})

test('step timings use assistant message time rather than later tool execution', () => {
  const nodes = new Map([
    ['a', {
      kind: 'assistant-step', key: 'a',
      location: { kind: 'step', step: { start: { time: 1000 }, end: { time: 9000 } }, turn: { turn: 1 } },
      data: { status: 'settled', time: 5000, finalNode: { time: 5000 } },
    }],
    ['b', {
      kind: 'assistant-step', key: 'b',
      location: { kind: 'step', step: { start: { time: 2000 } }, turn: { turn: 2 } },
      data: { status: 'running', time: 2100 },
    }],
    ['c', {
      kind: 'assistant-step', key: 'c',
      location: { kind: 'turn', turn: { turn: 3 } },
      data: { status: 'settled', time: 3000 },
    }],
    ['d', {
      kind: 'assistant-step', key: 'd',
      location: { kind: 'step', step: { start: { time: 4000 } }, turn: { turn: 4 } },
      data: { status: 'interrupted', time: 4500 },
    }],
  ])
  const snapshot = { nodes: { values: () => [...nodes.values()] } }
  const timings = api.computeThoughtTimings(snapshot)
  assert.equal(timings.get('a').start, 1000)
  assert.equal(timings.get('a').end, 5000)
  assert.equal(timings.get('b').start, 2000)
  assert.equal(timings.get('b').end, null)
  assert.equal(timings.has('c'), false)
  assert.equal(timings.get('d').end, 4500)
  assert.equal(api.computeThoughtTimings(null).size, 0)
})

test('group timing uses tool call start and result time across members', () => {
  assert.deepEqual(plain(api.nodeTiming({
    kind: 'tool-call',
    data: { root: { kind: 'tool-result', callTime: 1000, time: 2500 } },
  })), { start: 1000, end: 2500 })
  assert.deepEqual(plain(api.nodeTiming({
    kind: 'tool-call',
    data: { root: { phase: 'start', time: 3000 } },
  })), { start: 3000, end: null })
  assert.deepEqual(plain(api.nodeTiming({
    kind: 'assistant-step',
    location: { kind: 'step', step: { start: { time: 500 } } },
    data: { status: 'settled', time: 1800, finalNode: { time: 1800 } },
  })), { start: 500, end: 1800 })

  const nodes = new Map([
    ['a', {
      kind: 'tool-call',
      data: { root: { kind: 'tool-result', callTime: 1000, time: 2000 } },
    }],
    ['b', {
      kind: 'tool-call',
      data: { root: { kind: 'tool-result', callTime: 1500, time: 3600 } },
    }],
    ['c', {
      kind: 'tool-call',
      data: { root: { phase: 'start', time: 3700 } },
    }],
  ])
  const timing = api.computeGroupTiming({
    members: [{ key: 'a' }, { key: 'b' }, { key: 'c' }],
  }, { get: key => nodes.get(key) })
  assert.deepEqual(plain(timing), { start: 1000, end: 3600 })
  assert.deepEqual(plain(api.computeGroupTiming({}, undefined)), { start: null, end: null })
})

test('current session comes from mainView retention', () => {
  assert.equal(api.selectCurrentSession({ ids: ['a', 'b'], byId: { a: { retainedBy: {} }, b: { retainedBy: { mainView: 1 } } } }), 'b')
  assert.equal(api.selectCurrentSession({ ids: [], byId: {} }), undefined)
})

test('plugin registers the Claude body and the trajectory overlay, not a turn-tail card', () => {
  const calls = []
  const ctx = {
    effect(fn) { calls.push(['effect', fn]); return fn() },
    locale: { register(ns, dicts) { calls.push(['locale', ns, Object.keys(dicts)]); return () => {} } },
    sessions: { binding: () => undefined },
    uiConversation: { binding: () => { throw new Error('unused') } },
    slots: {
      inject(name, callback) { calls.push(['inject', name, callback]) },
      register(options) { calls.push(['register', options]); return () => {} },
    },
  }
  plugin.apply(ctx)
  assert.deepEqual(plain(plugin.inject), ['slots', 'locale', 'sessions', 'uiConversation'])
  assert.deepEqual(calls.find(call => call[0] === 'locale'), ['locale', 'claudeStyleTrajectory', ['zh', 'en']])
  const reasonInjection = calls.find(call => call[0] === 'inject' && call[1] === 'conversation.chat.reasoning.body')
  reasonInjection[2]()
  const reasonRegistration = calls.find(call => call[0] === 'register' && call[1].name === 'conversation.chat.reasoning.body')[1]
  assert.equal(reasonRegistration.priority, -100)
  const overlayInjection = calls.find(call => call[0] === 'inject' && call[1] === 'shell.overlay')
  overlayInjection[2]()
  const overlayRegistration = calls.find(call => call[0] === 'register' && call[1].name === 'shell.overlay')[1]
  assert.equal(overlayRegistration.id, 'claude-style-trajectory-overlay')
  const injected = overlayRegistration.inject()
  assert.equal(typeof injected.getChat, 'function')
  assert.equal(typeof injected.getConversation, 'function')
  assert.equal(calls.some(call => call[0] === 'inject' && call[1] === 'conversation.chat.turnTail'), false)
  assert.match(source, /data-ccx-group/)
  assert.match(source, /data-ccx-tool/)
})

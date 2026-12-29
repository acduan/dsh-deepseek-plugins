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
  AbortController,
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
  assert.equal(manifest.version, '1.3.1')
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

test('plugin registers the trajectory overlay and optional tool translation, not a reasoning body or turn-tail card', () => {
  const calls = []
  const ctx = {
    effect(fn) { calls.push(['effect', fn]); return fn() },
    inject(deps, callback) { calls.push(['inject-deps', deps, callback]); return () => {} },
    locale: {
      register(ns, dicts) { calls.push(['locale', ns, Object.keys(dicts)]); return () => {} },
      getSnapshot() { return { active: 'zh' } },
    },
    sessions: { binding: () => undefined },
    uiConversation: { binding: () => { throw new Error('unused') } },
    slots: {
      inject(name, callback) { calls.push(['inject', name, callback]) },
      register(options) { calls.push(['register', options]); return () => {} },
    },
  }
  plugin.apply(ctx)
  assert.deepEqual(plain(plugin.inject), ['slots', 'locale', 'sessions', 'uiConversation', 'remote'])
  assert.deepEqual(calls.find(call => call[0] === 'locale'), ['locale', 'claudeStyleTrajectory', ['zh', 'en']])
  assert.equal(calls.some(call => call[0] === 'inject' && call[1] === 'conversation.chat.reasoning.body'), false)
  assert.equal(calls.some(call => call[0] === 'register' && call[1]?.name === 'conversation.chat.reasoning.body'), false)
  assert.doesNotMatch(source, /conversation\.chat\.reasoning\.body/)
  const remoteInjection = calls.find(call => call[0] === 'inject-deps')
  assert.deepEqual(plain(remoteInjection[1]), ['remote', 'remote:cotTranslation'])
  const fakeTranslation = {
    limits: async () => ({ ok: true, value: { maxTextChars: 4000, preferences: { provider: 'bing', targetLanguage: 'auto' } } }),
    translate: async () => ({ ok: true, value: '' }),
  }
  remoteInjection[2]({
    remote: { cotTranslation: fakeTranslation },
    effect: fn => fn(),
  })
  const overlayInjection = calls.find(call => call[0] === 'inject' && call[1] === 'shell.overlay')
  overlayInjection[2]()
  const overlayRegistration = calls.find(call => call[0] === 'register' && call[1].name === 'shell.overlay')[1]
  assert.equal(overlayRegistration.id, 'claude-style-trajectory-overlay')
  const injected = overlayRegistration.inject()
  assert.equal(typeof injected.getChat, 'function')
  assert.equal(typeof injected.getConversation, 'function')
  assert.equal(injected.getTranslationService(), fakeTranslation)
  assert.equal(injected.getLocale(), 'zh')
  assert.equal(calls.some(call => call[0] === 'inject' && call[1] === 'conversation.chat.turnTail'), false)
  assert.match(source, /data-ccx-group/)
  assert.match(source, /data-ccx-tool/)
  assert.match(source, /data-ccx-summary-text/)
  assert.match(source, /data-ccx-diff-added/)
  assert.match(source, /data-ccx-diff-removed/)
})

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

async function summaryTranslator(context, translate, maxTextChars = 4000) {
  const requests = []
  const service = {
    limits: async () => ({ ok: true, value: { maxTextChars, preferences: { provider: 'bing', targetLanguage: 'zh' } } }),
    translate: async ({ text }) => {
      requests.push(text)
      return { ok: true, value: translate(text) }
    },
  }
  const manager = api.createSummaryTranslation({ getService: () => service, onChange: () => {} })
  context.after(() => manager.dispose())
  manager.lookup('Read files')
  await tick()
  return { manager, requests }
}

test('pure shell commands, code and paths never reach the translator', async context => {
  const { manager, requests } = await summaryTranslator(context, text => text)
  for (const text of [
    'git status --short', 'npm run build', 'ls -la | grep src', 'Get-ChildItem -Path . -Recurse',
    'find . -name "*.js"', 'custom-tool --config example.yml', 'get-content .\\test.ps1',
    'const result = await fetch(url)', 'result = read_file(path)', 'console.log("hello world");',
    '`echo hello`', '```js\nconst value = 1\n```', 'src/main.ts', 'C:\\repo\\client.js',
  ]) assert.equal(manager.lookup(text), undefined)
  await tick()
  assert.deepEqual(requests, [])
})

test('shell translation masks technical fragments and restores them per original description', async context => {
  const { manager, requests } = await summaryTranslator(context, text => text.replace(/^Check/, '检查').replace(' and ', ' 和 '))
  const cases = [
    ['Check package.json dependencies', '检查 package.json dependencies'],
    ['Check index.js dependencies', '检查 index.js dependencies'],
    ['Check npm test and git status --short', '检查 npm test 和 git status --short'],
    ['Check getUserInfo() and `const name = user.name`', '检查 getUserInfo() 和 `const name = user.name`'],
    ['Check https://example.com/a?q=1 and src/app.ts', '检查 https://example.com/a?q=1 和 src/app.ts'],
    ['Check "C:\\My App\\a.ps1" and --output=out.txt', '检查 "C:\\My App\\a.ps1" 和 --output=out.txt'],
    ['Check --output "a b" and --format json', '检查 --output "a b" 和 --format json'],
  ]
  for (const [original] of cases) manager.lookup(original)
  await tick()
  assert.equal(requests.length, cases.length)
  for (const request of requests) assert.match(request, /^Check __CCX0__(?: dependencies| and __CCX1__(?: __CCX2__)?)$/)
  for (const [original, expected] of cases) assert.equal(manager.lookup(original), expected)
  assert.equal(requests.length, cases.length)
})

test('translated word order can change without altering inline code', async context => {
  const { manager, requests } = await summaryTranslator(context, () => '在 __CCX1__ 中查找 __CCX0__')
  const text = 'Find `name => "a  b"` in client.js'
  manager.lookup(text)
  await tick()
  assert.deepEqual(requests, ['Find __CCX0__ in __CCX1__'])
  assert.equal(manager.lookup(text), '在 client.js 中查找 `name => "a  b"`')
})

test('invalid placeholders fall back to the original without retrying', async context => {
  const { manager, requests } = await summaryTranslator(context, text => {
    if (text.startsWith('Read')) return '读取文件'
    if (text.startsWith('List')) return '列出 __CCX0__ __CCX0__'
    return '编辑 __CCX0__ __CCX9__'
  })
  const inputs = ['Read client.js', 'List client.js', 'Edit client.js']
  for (const text of inputs) manager.lookup(text)
  await tick()
  for (const text of inputs) assert.equal(manager.lookup(text), undefined)
  assert.equal(requests.length, inputs.length)
})

test('masked descriptions still respect provider limits and reserved markers', async context => {
  const { manager, requests } = await summaryTranslator(context, text => text, 12)
  manager.lookup('Read a.js')
  manager.lookup('Use __CCX0__')
  await tick()
  assert.deepEqual(requests, [])
})

test('shell descriptions reuse the built-in cotTranslation service', async () => {
  const requests = []
  const service = {
    limits: async () => ({
      ok: true,
      value: { maxTextChars: 4000, preferences: { provider: 'bing', targetLanguage: 'auto' }, availableProviders: ['bing'] },
    }),
    translate: async (request) => {
      requests.push(request)
      return { ok: true, value: '读取文件' }
    },
  }
  let changes = 0
  const manager = api.createSummaryTranslation({
    getService: () => service,
    getLocale: () => 'zh',
    onChange: () => { changes += 1 },
  })
  let translated
  for (let index = 0; index < 10 && translated === undefined; index += 1) {
    translated = manager.lookup('Read files', 'session-1')
    await tick()
  }
  assert.equal(translated, '读取文件')
  assert.deepEqual(plain(requests), [{
    text: 'Read files',
    provider: 'bing',
    targetLanguage: 'zh',
    sessionId: 'session-1',
  }])
  assert.ok(changes >= 2)
  assert.equal(manager.lookup('Read files', 'session-1'), '读取文件')
  assert.equal(requests.length, 1)
  assert.equal(manager.lookup('Other files', 'session-1', false), undefined)
  await tick()
  assert.equal(requests.length, 1)
  manager.dispose()
})

test('tool translation skips an English target and tolerates a missing service', async () => {
  const requests = []
  const service = {
    limits: async () => ({
      ok: true,
      value: { maxTextChars: 4000, preferences: { provider: 'bing', targetLanguage: 'auto' }, availableProviders: ['bing'] },
    }),
    translate: async (request) => {
      requests.push(request)
      return { ok: true, value: 'Read files' }
    },
  }
  const english = api.createSummaryTranslation({
    getService: () => service,
    getLocale: () => 'en',
    onChange: () => {},
  })
  english.lookup('Read files', 'session-1')
  for (let index = 0; index < 5; index += 1) await tick()
  assert.equal(english.lookup('Read files', 'session-1'), undefined)
  assert.equal(requests.length, 0)
  english.dispose()

  const missing = api.createSummaryTranslation({
    getService: () => undefined,
    getLocale: () => 'zh',
    onChange: () => {},
  })
  assert.equal(missing.lookup('Read files', 'session-1'), undefined)
  missing.dispose()
})

test('explicit provider and target language from the translation plugin are passed through', async () => {
  const requests = []
  const service = {
    limits: async () => ({
      ok: true,
      value: { maxTextChars: 4000, preferences: { provider: 'llm', targetLanguage: 'zh' }, availableProviders: ['bing', 'llm'] },
    }),
    translate: async (request) => {
      requests.push(request)
      return { ok: true, value: '读取文件' }
    },
  }
  const manager = api.createSummaryTranslation({
    getService: () => service,
    getLocale: () => 'en',
    onChange: () => {},
  })
  let translated
  for (let index = 0; index < 10 && translated === undefined; index += 1) {
    translated = manager.lookup('Read files', 'session-1')
    await tick()
  }
  assert.equal(translated, '读取文件')
  assert.deepEqual(plain(requests), [{
    text: 'Read files',
    provider: 'llm',
    targetLanguage: 'zh',
    sessionId: 'session-1',
  }])
  manager.dispose()
})

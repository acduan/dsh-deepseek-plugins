import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
let entry
const scheduledTimers = []
const sandbox = {
  window: {
    __ModuleLoader__: { load(value) { entry = value } },
    setTimeout(callback, delay) { scheduledTimers.push(callback); return scheduledTimers.length },
    clearTimeout() {},
  },
  console,
  document: {
    querySelectorAll() { return [] },
    querySelector() { return null },
    documentElement: {},
  },
  getComputedStyle() { return { getPropertyValue() { return 'Highlight' } } },
}
vm.runInNewContext(source, sandbox)
const reactStub = {
  createElement: () => null,
  memo: component => component,
  useMemo: factory => factory(),
  useState: initial => [initial, () => {}],
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: initial => ({ current: initial }),
  useCallback: fn => fn,
  useId: () => 'test',
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
}
const plugin = entry.factory(() => reactStub)
const api = entry.factory.test.sessionSearch
const locate = entry.factory.test.locate
const plain = value => JSON.parse(JSON.stringify(value))
const translate = (key, vars) => vars === undefined ? key : `${key}:${JSON.stringify(vars)}`

function makeTreeRow(key, attrs = {}) {
  return {
    attributes: { 'data-row-key': key, ...attrs },
    clicks: 0,
    scrolls: [],
    animations: 0,
    getAttribute(name) { return this.attributes[name] ?? null },
    setAttribute(name, value) { this.attributes[name] = String(value) },
    click() {
      this.clicks += 1
      if (this.onClick) this.onClick()
    },
    scrollIntoView(options) { this.scrolls.push(options) },
    animate() { this.animations += 1; return {} },
  }
}

function createTreeDocument(tree) {
  return {
    querySelectorAll(selector) {
      return selector === '[data-row-key]' ? [...tree.values()] : []
    },
    querySelector(selector) {
      if (selector === '[data-row-key^="workspace:"]') {
        return [...tree.keys()].some(key => key.startsWith('workspace:')) ? {} : null
      }
      return null
    },
    documentElement: {},
  }
}

test('manifest declares client, display resources, and shortcut injection', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.equal(manifest.name, '@local/recent-sessions')
  assert.equal(manifest.version, '1.5.0')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-workspace'))
  for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'locale/*.json', 'icon.svg', 'README.md']) {
    assert.ok(manifest.files.includes(required), `missing files entry ${required}`)
  }
  for (const locale of ['zh', 'en']) {
    const messages = JSON.parse(fs.readFileSync(path.join(root, 'locale', `${locale}.json`), 'utf8'))
    assert.ok(messages.meta.title.length > 3)
    assert.ok(messages.meta.description.length > 20)
  }
})

test('search dictionaries contain the same keys in Chinese and English', () => {
  const { zh, en } = api.messages
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(zh)) {
    assert.equal(typeof zh[key], 'string')
    assert.equal(typeof en[key], 'string')
  }
  for (const category of ['all', 'user', 'trajectory', 'artifact']) {
    assert.equal(typeof zh['category.' + category], 'string')
    assert.equal(typeof en['category.' + category], 'string')
  }
})

test('query parsing, sanitizing, highlighting, and snippet windows behave safely', () => {
  assert.equal(api.sanitizeQuery('a\u0000b\nc').length, 5)
  assert.equal(api.sanitizeQuery('x'.repeat(300)).length, 200)
  assert.deepEqual(plain(api.parseTerms('  "Alpha"  beta alpha ')), ['alpha', 'beta'])
  assert.deepEqual(plain(api.findRanges('aba ba', ['a', 'ba'])), [{ start: 0, end: 3 }, { start: 4, end: 6 }])
  const snippet = api.snippetFor('prefix alpha beta suffix', ['alpha', 'beta'], 3, 12)
  assert.ok(snippet.text.includes('alpha'))
  assert.ok(snippet.text.startsWith('…'))
  assert.ok(snippet.ranges.length >= 1)
  assert.equal(api.snippetFor('no match here', ['alpha']), null)
  assert.equal(api.snippetFor('   ', ['alpha']), null)
})

test('node text extraction includes reasoning, messages, and collapsed tool content but skips ids', () => {
  const assistant = {
    kind: 'assistant-step',
    data: {
      status: 'settled',
      step: 2,
      blocks: [
        { kind: 'reasoning', text: 'We need to inspect the search index.' },
        { kind: 'text', text: 'Implemented the dialog.' },
        { kind: 'tool-call', name: 'read', argsRaw: '{"path":"client.js"}' },
      ],
      finalNode: { blocks: [{ kind: 'text', text: 'Implemented the dialog.' }], messageId: 'secret-message-id' },
    },
  }
  const text = api.nodeSearchText(assistant)
  assert.match(text, /inspect the search index/)
  assert.match(text, /Implemented the dialog/)
  assert.match(text, /client\.js/)
  assert.doesNotMatch(text, /secret-message-id/)
  const tool = {
    kind: 'tool-call',
    data: { root: { phase: 'done', name: 'bash', argsRaw: '{"command":"node --test"}', content: [{ type: 'text', text: 'all passed' }], callId: 'skip-this-id', subCalls: [] } },
  }
  const toolText = api.nodeSearchText(tool)
  assert.match(toolText, /node --test/)
  assert.match(toolText, /all passed/)
  assert.doesNotMatch(toolText, /skip-this-id/)
})

test('current conversation search requires every term, keeps order, and every result is anchored by node key', () => {
  const nodes = new Map([
    ['k-user', { kind: 'user', location: { kind: 'turn', turn: { turn: 1 } }, data: { content: [{ type: 'text', text: 'Please add a search dialog' }] } }],
    ['k-assistant', { kind: 'assistant-step', location: { kind: 'step', step: { step: 1 }, turn: { turn: 1 } }, data: { blocks: [{ kind: 'reasoning', text: 'I should design the search dialog with two tabs.' }] } }],
    ['k-tool', { kind: 'tool-call', location: { kind: 'turn', turn: { turn: 2 } }, data: { root: { name: 'read', argsRaw: '{"path":"client.js"}', content: [{ type: 'text', text: 'dialog code' }], subCalls: [] } } }],
  ])
  const snapshot = { order: ['k-user', 'k-assistant', 'k-tool'], nodes: { get: key => nodes.get(key) } }
  const results = plain(api.searchChatSnapshot(snapshot, ['search', 'dialog']))
  assert.deepEqual(results.map(result => result.key), ['k-user', 'k-assistant'])
  assert.deepEqual(results.map(result => result.category), ['user', 'trajectory'])
  assert.equal(results[0].turn, 1)
  assert.equal(results[0].fromReasoning, false)
  assert.equal(results[1].fromReasoning, true)
  assert.ok(results[0].snippet.includes('search'))
  assert.deepEqual(plain(api.searchChatSnapshot(snapshot, ['nothing-here'])), [])
  assert.deepEqual(plain(api.searchChatSnapshot(null, ['search'])), [])
})

test('current search classifies user prompts, process trajectory, and delivered artifacts', () => {
  const nodes = new Map([
    ['k-user', { key: 'k-user', kind: 'user', location: { kind: 'turn', turn: { turn: 1 } }, data: { content: [{ type: 'text', text: '请检查交付材料' }] } }],
    ['k-assistant', {
      key: 'k-assistant', kind: 'assistant-step',
      location: { kind: 'step', step: { step: 1 }, turn: { turn: 1 } },
      data: {
        status: 'settled', step: 1, finalNode: { seq: 12 },
        blocks: [
          { kind: 'reasoning', text: '先梳理审批证据和约束条件。' },
          { kind: 'text', text: '最终结论：交付方案已通过，报告文件为 report.pdf。' },
          { kind: 'tool-call', name: 'present', argsRaw: '{"files":[]}' },
        ],
      },
    }],
    ['k-present', {
      key: 'k-present', kind: 'tool-call', location: { kind: 'turn', turn: { turn: 1 } },
      data: { root: { name: 'present', argsRaw: '{"files":[{"path":"report.pdf"}]}', content: [{ type: 'text', text: '交付结果：已生成最终报告' }], subCalls: [] } },
    }],
    ['k-context', { key: 'k-context', kind: 'context', location: { kind: 'turn', turn: { turn: 1 } }, data: { content: [{ type: 'text', text: '系统上下文：审批规则为只读。' }] } }],
    ['k-tail', { key: 'k-tail', kind: 'turn-tail', location: { kind: 'turn', turn: { turn: 1 } }, data: { closing: { finalNode: { seq: 12 } } } }],
  ])
  const deliverables = { presented: [{ path: 'report.pdf' }], produced: [{ path: 'notes.md' }] }
  const turnData = { get: key => key === 'deliverables' ? deliverables : undefined }
  const snapshot = {
    order: ['k-user', 'k-assistant', 'k-present', 'k-context', 'k-tail'],
    nodes: { get: key => nodes.get(key), values: () => [...nodes.values()] },
    timeline: { turns: new Map([[1, { turn: 1, data: turnData }]]) },
  }
  const documents = plain(api.collectSearchDocuments(snapshot))
  const categories = new Set(documents.map(document => document.category))
  assert.deepEqual([...categories].sort(), ['artifact', 'trajectory', 'user'])
  const conclusion = plain(api.searchChatSnapshot(snapshot, ['交付方案已通过']))
  assert.equal(conclusion.length, 1)
  assert.equal(conclusion[0].category, 'artifact')
  assert.equal(conclusion[0].subkind, 'conclusion')
  assert.equal(conclusion[0].key, 'k-assistant')
  const reasoning = plain(api.searchChatSnapshot(snapshot, ['审批证据']))
  assert.equal(reasoning[0].category, 'trajectory')
  assert.equal(reasoning[0].fromReasoning, true)
  const result = plain(api.searchChatSnapshot(snapshot, ['最终报告']))
  assert.equal(result[0].category, 'artifact')
  assert.equal(result[0].subkind, 'present')
  assert.equal(result[0].key, 'k-present')
  const context = plain(api.searchChatSnapshot(snapshot, ['只读']))
  assert.equal(context[0].category, 'trajectory')
  const file = plain(api.searchChatSnapshot(snapshot, ['report.pdf']))
  const reportFile = file.find(result => result.category === 'artifact' && result.subkind === 'file')
  assert.ok(reportFile)
  assert.equal(reportFile.key, 'k-tail')
  const produced = plain(api.searchChatSnapshot(snapshot, ['notes.md']))
  assert.equal(produced[0].category, 'artifact')
})

test('locating a conclusion prefers the response part over the reasoning part sharing its node key', () => {
  const make = (group, text) => ({
    textContent: text,
    getAttribute: name => name === 'data-chat-group-part' ? group : null,
  })
  const reasoning = make('reasoning', 'Thought about the tests and delivery')
  const response = make('response', '最近会话与搜索的 10 项测试全部通过。')
  const terms = ['10', '项测试全部通过']
  assert.equal(
    api.pickChatTarget([reasoning, response], { subkind: 'conclusion', fromReasoning: false }, terms),
    response,
  )
  assert.equal(
    api.pickChatTarget([reasoning, response], { subkind: 'assistant', fromReasoning: true }, ['delivery']),
    reasoning,
  )
  assert.equal(
    api.pickChatTarget([reasoning, response], { subkind: 'assistant', fromReasoning: false }, terms),
    response,
  )
})

test('global metadata search ranks titles before path matches and recent list excludes archived, blank, and subagents', () => {
  const list = {
    ids: ['s-title', 's-path', 's-old', 's-blank', 's-sub', 's-archived'],
    byId: {
      's-title': { id: 's-title', title: 'Search dialog design', displayTitle: 'Search dialog design', cwd: 'E:\\work\\a', updatedAt: 1000, blank: false, origin: 'user' },
      's-path': { id: 's-path', title: 'Other task', displayTitle: 'Other task', cwd: 'E:\\work\\search-dialog', updatedAt: 2000, blank: false, origin: 'user' },
      's-old': { id: 's-old', title: 'Old task', displayTitle: 'Old task', cwd: 'E:\\work\\old', updatedAt: 500, blank: false, origin: 'user' },
      's-blank': { id: 's-blank', title: 'Blank', displayTitle: 'Blank', cwd: 'E:\\work\\a', updatedAt: 5000, blank: true, origin: 'user' },
      's-sub': { id: 's-sub', title: 'Search subagent', displayTitle: 'Search subagent', cwd: 'E:\\work\\a', updatedAt: 6000, blank: false, origin: 'subagent' },
      's-archived': { id: 's-archived', title: 'Search archived', displayTitle: 'Search archived', cwd: 'E:\\work\\a', updatedAt: 7000, blank: false, origin: 'user' },
    },
  }
  const workspaces = [
    { workspaceId: 'w1', title: 'Plugin work', path: 'E:\\work', sessionIds: ['s-title', 's-old'] },
    { workspaceId: 'w2', title: '', path: 'E:\\work\\search-dialog', sessionIds: ['s-path'] },
  ]
  const archived = new Set(['s-archived'])
  const results = plain(api.searchMetadata(list, workspaces, archived, ['search', 'dialog'], translate))
  assert.deepEqual(results.map(row => row.sessionId), ['s-title', 's-path'])
  assert.equal(results[0].workspace, 'Plugin work')
  assert.equal(results[1].workspace, 'search-dialog')
  const recent = plain(api.recentSessions(list, workspaces, archived, translate, 10))
  assert.deepEqual(recent.map(row => row.sessionId), ['s-path', 's-title', 's-old'])
})

test('global metadata search matches and marks workspace names even when the session title does not match', () => {
  const list = {
    ids: ['s1', 's2'],
    byId: {
      s1: { id: 's1', title: 'Other task', displayTitle: 'Other task', cwd: 'E:\\work\\x', updatedAt: 1000, blank: false, origin: 'user' },
      s2: { id: 's2', title: '不同标题', displayTitle: '不同标题', cwd: 'E:\\work\\y', updatedAt: 2000, blank: false, origin: 'user' },
    },
  }
  const workspaces = [
    { workspaceId: 'w1', title: '西昌文旅大屏验证测试', path: 'E:\\work\\x', sessionIds: ['s1'] },
    { workspaceId: 'w2', title: '其他工作区', path: 'E:\\work\\y', sessionIds: ['s2'] },
  ]
  const results = plain(api.searchMetadata(list, workspaces, new Set(), ['西昌文旅大屏验证测试'], translate))
  assert.equal(results.length, 1)
  assert.equal(results[0].sessionId, 's1')
  assert.equal(results[0].workspaceMatch, true)
  assert.equal(results[0].workspace, '西昌文旅大屏验证测试')
})

test('search stream items merge by session while preserving order; controller resets only on fresh open', () => {
  const merged = plain(api.mergeSearchItems(
    [{ sessionId: 'a', snippet: 'old a' }, { sessionId: 'b', snippet: 'b' }],
    [{ sessionId: 'a', snippet: 'new a' }, { sessionId: 'c', snippet: 'c' }]))
  assert.deepEqual(merged.map(item => item.sessionId), ['a', 'b', 'c'])
  assert.equal(merged[0].snippet, 'new a')

  const controller = api.createSearchController()
  let notifications = 0
  const stop = controller.subscribe(() => { notifications += 1 })
  assert.equal(controller.getSnapshot().open, false)
  controller.open()
  assert.equal(controller.getSnapshot().open, true)
  assert.equal(controller.getSnapshot().openCount, 1)
  controller.open()
  assert.equal(controller.getSnapshot().openCount, 1)
  assert.equal(controller.getSnapshot().focusCount, 2)
  controller.close()
  assert.equal(controller.getSnapshot().open, false)
  controller.open()
  assert.equal(controller.getSnapshot().openCount, 2)
  stop()
  controller.close()
  assert.equal(notifications, 4)
})

test('active session is derived from mainView retention and relative time localizes', () => {
  const state = { ids: ['a', 'b'], byId: { a: { retainedBy: {} }, b: { retainedBy: { mainView: 2 } } } }
  assert.equal(api.selectCurrentSession(state), 'b')
  assert.equal(api.selectCurrentSession({ ids: [], byId: {} }), undefined)
  const now = Date.UTC(2026, 0, 10, 12, 0, 0)
  assert.equal(api.relativeTime(now - 10_000, translate, now), 'time.justNow')
  assert.equal(api.relativeTime(now - 60_000, translate, now), 'time.minute:{"count":1}')
  assert.equal(api.relativeTime(now - 2 * 3600_000, translate, now), 'time.hours:{"count":2}')
  assert.equal(api.relativeTime(now - 2 * 86400_000, translate, now), 'time.days:{"count":2}')
})

test('apply registers Ctrl+F as a fixed action and opens the search controller outside code editors', () => {
  const calls = []
  let fixedCommand
  let fixedObserver
  let activePanelId = null
  const ctx = {
    get() { return undefined },
    effect(fn) { calls.push(['effect', fn]); return fn() },
    locale: {
      bind() { return translate },
      register(ns, dicts) { calls.push(['locale', ns, Object.keys(dicts)]); return () => {} },
    },
    shortcuts: {
      platform: 'windows',
      describeBinding() {
        return { binding: { code: 'KeyF', modifiers: ['control'] }, keys: ['Ctrl', 'F'], issue: null, conflicts: ['codeViewer.find'] }
      },
      registerFixed(value) { fixedCommand = value; calls.push(['fixed', value.id]); return () => {} },
      observeFixedInput(listener) { fixedObserver = listener; calls.push(['observeFixedInput']); return () => {} },
    },
    layout: { panelInfo: { getSnapshot: () => ({ activePanelId }) } },
    sessions: {
      binding: () => undefined,
      searchStream: () => ({ async *[Symbol.asyncIterator]() {} }),
    },
    uiConversation: { binding: () => { throw new Error('unused') } },
    uiWorkspace: { openSession() {}, startSession() {}, pickDirectory: async () => null, openWorkspace: async () => {} },
    workspaces: { list: { getSnapshot: () => ({ items: [] }) }, create: async () => ({ workspaceId: 'w' }) },
    slots: {
      inject(name, callback) { calls.push(['inject', name]); callback() },
      register(options) { calls.push(['register', options]); return () => {} },
    },
  }
  plugin.apply(ctx)
  assert.ok(plugin.inject.includes('shortcuts'))
  assert.ok(plugin.inject.includes('sessions'))
  assert.ok(plugin.inject.includes('uiConversation'))
  assert.equal(fixedCommand.id, 'session.find')
  assert.equal(fixedCommand.group, 'application')
  assert.deepEqual(plain(fixedCommand.bindings), [{ code: 'KeyF', modifiers: ['primary'] }])
  assert.deepEqual(plain(fixedCommand.keys), ['Ctrl', 'F'])
  assert.equal(typeof fixedObserver, 'function')
  const registration = calls.find(call => call[0] === 'register' && call[1].id === 'session-search')[1]
  const injected = registration.inject()
  assert.deepEqual(plain(injected.controller.getSnapshot()), { open: false, openCount: 0, focusCount: 0 })
  assert.equal(typeof injected.revealSession, 'function')

  const input = {
    type: 'keydown',
    gesture: { code: 'KeyF', control: true, meta: false, alt: false, shift: false, composing: false, defaultPrevented: false, repeat: false },
    context: { region: 'page', modal: null, target: null },
    consumed: false,
    consume() { this.consumed = true },
  }
  fixedObserver(input)
  assert.equal(input.consumed, true)
  assert.equal(injected.controller.getSnapshot().open, true)
  // A second press only refocuses the open search layer.
  fixedObserver(input)
  assert.equal(injected.controller.getSnapshot().openCount, 1)
  assert.equal(injected.controller.getSnapshot().focusCount, 2)
  injected.controller.close()

  // Focus inside a code editor leaves Mod+F to the code viewer's own search.
  const editorInput = {
    ...input,
    consumed: false,
    context: { region: 'page', modal: null, target: { closest: selector => selector === '.cm-editor' ? {} : null } },
  }
  fixedObserver(editorInput)
  assert.equal(editorInput.consumed, false)
  assert.equal(injected.controller.getSnapshot().open, false)

  // Other pages do not take Ctrl+F away from the browser.
  activePanelId = 'plugins'
  const otherPageInput = { ...input, consumed: false }
  fixedObserver(otherPageInput)
  assert.equal(otherPageInput.consumed, false)
  assert.equal(injected.controller.getSnapshot().open, false)
  assert.equal(injected.platform, 'windows')

  const recentRegistration = calls.find(call => call[0] === 'register' && call[1].id === 'local.recent-sessions')[1]
  const recentInjected = recentRegistration.inject()
  assert.equal(typeof recentInjected.openSearch, 'function')
  assert.equal(typeof recentInjected.revealStore.request, 'function')
  recentInjected.revealStore.request('s1', 'w1')
  assert.equal(recentInjected.revealStore.get().sessionId, 's1')
  recentInjected.openSearch()
  assert.equal(injected.controller.getSnapshot().open, true)
})

test('workspace ancestry mirrors the host nested tree and owning workspace follows membership', () => {
  const items = [
    { workspaceId: 'p', path: 'E:\\work', sessionIds: ['s-root'] },
    { workspaceId: 'c', path: 'E:\\work\\sub', sessionIds: ['s-mid'] },
    { workspaceId: 'g', path: 'E:\\work\\sub\\leaf', sessionIds: ['s-leaf'] },
    { workspaceId: 'other', path: 'E:\\work\\sub2', sessionIds: ['s-other'] },
  ]
  assert.equal(locate.folderPathKey('E:\\work\\sub\\'), 'E:/work/sub')
  assert.equal(locate.folderPathKey('/home/me/project/'), '/home/me/project')
  assert.equal(locate.owningParentFolder('E:\\work\\sub\\leaf', ['E:\\work', 'E:\\work\\sub']), 'E:\\work\\sub')
  assert.deepEqual(plain(locate.workspaceAncestorIds(items, 'g')), ['p', 'c'])
  assert.deepEqual(plain(locate.workspaceAncestorIds(items, 'p')), [])
  assert.deepEqual(plain(locate.workspaceAncestorIds({ items }, 'other')), ['p'])
  assert.deepEqual(plain(locate.workspaceAncestorIds([
    { workspaceId: 'a', path: '/home/me' }, { workspaceId: 'b', path: '/home/me/app' },
  ], 'b')), ['a'])
  assert.equal(locate.owningWorkspaceOf(items, 's-leaf'), 'g')
  assert.equal(locate.owningWorkspaceOf({ items }, 'missing'), undefined)
})

test('workspace tree locator maps the main view to its listed row, including subagent ancestors', () => {
  const state = {
    ids: ['parent', 'child', 'side'],
    byId: {
      parent: { id: 'parent', retainedBy: { mainView: 0 }, origin: 'user' },
      child: { id: 'child', parentId: 'parent', origin: 'subagent', retainedBy: { mainView: 1 } },
      side: { id: 'side', parentId: 'parent', origin: 'side', retainedBy: {} },
    },
  }
  assert.equal(locate.selectCurrentRowSession(state), 'parent')
  assert.equal(locate.selectCurrentRowSession({
    ids: ['plain'],
    byId: { plain: { id: 'plain', retainedBy: { mainView: 1 }, origin: 'user' } },
  }), 'plain')
  // A retained subagent outside the Host list still maps to its listed ancestor.
  assert.equal(locate.selectCurrentRowSession({
    ids: [],
    byId: {
      parent: { id: 'parent', retainedBy: { mainView: 0 }, origin: 'user' },
      hiddenChild: { id: 'hiddenChild', parentId: 'parent', origin: 'subagent', retainedBy: { mainView: 1 } },
    },
  }), 'parent')
  assert.equal(locate.selectCurrentRowSession({ ids: [], byId: {} }), undefined)
})

test('location tracker reveals only new blank sessions and workspace switches', () => {
  const workspaces = [
    { workspaceId: 'wa', sessionIds: ['a1', 'a2', 'blankA'] },
    { workspaceId: 'wb', sessionIds: ['b1', 'blankB'] },
  ]
  const makeState = (currentId, rows) => {
    const byId = {}
    for (const [id, row] of Object.entries(rows)) byId[id] = { id, retainedBy: {}, ...row }
    if (currentId !== undefined) byId[currentId] = { ...byId[currentId], retainedBy: { mainView: 1 } }
    return { ids: Object.keys(rows), byId }
  }
  const tracker = locate.createLocationTracker()
  // The initial selection never moves the tree.
  assert.equal(tracker.update(makeState('a1', { a1: { blank: false, origin: 'user' } }), workspaces), null)
  // Opening an ordinary session in the same workspace leaves the scroll position alone.
  assert.equal(tracker.update(makeState('a2', { a1: { blank: false }, a2: { blank: false } }), workspaces), null)
  // Switching workspace locates the new selection.
  assert.deepEqual(
    plain(tracker.update(makeState('b1', { a2: { blank: false }, b1: { blank: false } }), workspaces)),
    { sessionId: 'b1', workspaceId: 'wb' })
  // A new blank session locates even inside the same workspace.
  assert.deepEqual(
    plain(tracker.update(makeState('blankB', { b1: { blank: false }, blankB: { blank: true } }), workspaces)),
    { sessionId: 'blankB', workspaceId: 'wb' })
  // A transient selection-less snapshot does not reset the tracker.
  assert.equal(tracker.update({ ids: [], byId: {} }, workspaces), null)
  assert.equal(tracker.update(makeState('blankB', { blankB: { blank: true } }), workspaces), null)
})

test('location tracker waits for workspace membership to resolve', () => {
  const tracker = locate.createLocationTracker()
  const stateA = {
    ids: ['a1'],
    byId: { a1: { id: 'a1', blank: false, retainedBy: { mainView: 1 } } },
  }
  assert.equal(tracker.update(stateA, [{ workspaceId: 'wa', sessionIds: ['a1'] }]), null)
  const newBlank = {
    ids: ['a1', 'newBlank'],
    byId: {
      a1: { id: 'a1', blank: false, retainedBy: {} },
      newBlank: { id: 'newBlank', blank: true, retainedBy: { mainView: 1 } },
    },
  }
  // The new blank appears before the workspace list includes it.
  const pending = tracker.update(newBlank, [{ workspaceId: 'wa', sessionIds: ['a1'] }])
  assert.equal(pending.sessionId, 'newBlank')
  assert.equal(pending.workspaceId, undefined)
  // Once the workspace list updates, the workspace header can be located too.
  assert.deepEqual(
    plain(tracker.update(newBlank, [
      { workspaceId: 'wa', sessionIds: ['a1'] },
      { workspaceId: 'wb', sessionIds: ['newBlank'] },
    ])),
    { sessionId: 'newBlank', workspaceId: 'wb' })
  assert.equal(tracker.update(newBlank, [
    { workspaceId: 'wa', sessionIds: ['a1'] },
    { workspaceId: 'wb', sessionIds: ['newBlank'] },
  ]), null)
})

test('location tracker waits for ready baselines and reveals the first session on an empty install', () => {
  // Fresh install: the lists settle empty, then the first created blank must be located.
  const tracker = locate.createLocationTracker()
  assert.equal(tracker.update({ phase: 'pending', ids: [], byId: {} }, { phase: 'pending', items: [] }), null)
  assert.equal(tracker.update({ phase: 'ready', ids: [], byId: {} }, { phase: 'ready', items: [] }), null)
  const created = {
    phase: 'ready',
    ids: ['blank'],
    byId: { blank: { id: 'blank', blank: true, retainedBy: { mainView: 1 } } },
  }
  const createdWorkspaces = { phase: 'ready', items: [{ workspaceId: 'w1', sessionIds: ['blank'] }] }
  assert.deepEqual(plain(tracker.update(created, createdWorkspaces)), { sessionId: 'blank', workspaceId: 'w1' })

  // A restored selection arriving while the lists are pending seeds the baseline without scrolling.
  const restored = locate.createLocationTracker()
  const restoredState = {
    phase: 'ready',
    ids: ['restored'],
    byId: { restored: { id: 'restored', blank: true, retainedBy: { mainView: 1 } } },
  }
  const restoredWorkspaces = { phase: 'ready', items: [{ workspaceId: 'w1', sessionIds: ['restored'] }] }
  assert.equal(restored.update({ phase: 'pending', ids: [], byId: {} }, { phase: 'pending', items: [] }), null)
  assert.equal(restored.update(restoredState, { phase: 'pending', items: [] }), null)
  assert.equal(restored.update(restoredState, restoredWorkspaces), null)
  // A later switch to another workspace is located normally.
  assert.deepEqual(plain(restored.update({
    phase: 'ready',
    ids: ['restored', 'otherBlank'],
    byId: {
      restored: { id: 'restored', blank: true, retainedBy: {} },
      otherBlank: { id: 'otherBlank', blank: true, retainedBy: { mainView: 1 } },
    },
  }, {
    phase: 'ready',
    items: [
      { workspaceId: 'w1', sessionIds: ['restored'] },
      { workspaceId: 'w2', sessionIds: ['otherBlank'] },
    ],
  })), { sessionId: 'otherBlank', workspaceId: 'w2' })

  // A baseline whose workspace membership resolves after the baseline is not revealed on startup.
  const late = locate.createLocationTracker()
  assert.equal(late.update(restoredState, { phase: 'ready', items: [] }), null)
  assert.equal(late.update(restoredState, restoredWorkspaces), null)
})

test('apply locates a newly created session in the workspace tree', () => {
  const tree = new Map()
  const previousDocument = sandbox.document
  sandbox.document = createTreeDocument(tree)
  const header = makeTreeRow('workspace:wb', { 'aria-expanded': 'false' })
  const row = makeTreeRow('session:blank-b')
  header.onClick = () => {
    header.setAttribute('aria-expanded', 'true')
    tree.set('session:blank-b', row)
  }
  tree.set('workspace:wb', header)
  const sessionListeners = new Set()
  const workspaceListeners = new Set()
  let sessionsState = {
    ids: ['a1'],
    byId: { a1: { id: 'a1', blank: false, retainedBy: { mainView: 1 } } },
    phase: 'ready',
    projectionsBySession: {},
  }
  let workspacesState = {
    items: [
      { workspaceId: 'wa', title: 'A', path: 'E:\\a', sessionIds: ['a1'] },
      { workspaceId: 'wb', title: 'B', path: 'E:\\b', sessionIds: ['blank-b'] },
    ],
  }
  const ctx = {
    get() { return undefined },
    effect(fn) { calls.push(['effect', fn]); return fn() },
    locale: {
      bind() { return translate },
      register(ns, dicts) { calls.push(['locale', ns, Object.keys(dicts)]); return () => {} },
    },
    sessions: {
      binding: () => undefined,
      searchStream: () => ({ async *[Symbol.asyncIterator]() {} }),
      list: {
        getSnapshot: () => sessionsState,
        subscribe(listener) { sessionListeners.add(listener); return () => sessionListeners.delete(listener) },
      },
    },
    workspaces: {
      list: {
        getSnapshot: () => workspacesState,
        subscribe(listener) { workspaceListeners.add(listener); return () => workspaceListeners.delete(listener) },
      },
    },
    uiConversation: { binding: () => { throw new Error('unused') } },
    uiWorkspace: { openSession() {}, startSession() {}, pickDirectory: async () => null, openWorkspace: async () => {} },
    slots: {
      inject(name, callback) { calls.push(['inject', name]); callback() },
      register(options) { calls.push(['register', options]); return () => {} },
    },
    shortcuts: {
      platform: 'windows',
      describeBinding() { return { binding: { code: 'KeyF', modifiers: ['control'] }, keys: ['Ctrl', 'F'], issue: null, conflicts: [] } },
      registerFixed() { return () => {} },
      observeFixedInput() { return () => {} },
    },
    layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }) } },
  }
  const calls = []
  try {
    plugin.apply(ctx)
    assert.equal(header.clicks, 0)
    // Startup selection is not a reveal trigger.
    assert.equal(scheduledTimers.length, 0)
    sessionsState = {
      ids: ['a1', 'blank-b'],
      byId: {
        a1: { id: 'a1', blank: false, retainedBy: {} },
        'blank-b': { id: 'blank-b', blank: true, retainedBy: { mainView: 1 } },
      },
      phase: 'ready',
      projectionsBySession: {},
    }
    for (const listener of sessionListeners) listener()
    assert.ok(scheduledTimers.length > 0)
    while (scheduledTimers.length > 0) {
      const next = scheduledTimers.shift()
      next()
    }
    assert.equal(header.clicks, 1)
    assert.equal(header.getAttribute('aria-expanded'), 'true')
    assert.equal(row.scrolls.length, 1)
    assert.ok(row.animations >= 1)
    assert.ok(header.animations >= 1)
  } finally {
    locate.cancelWorkspaceReveal()
    sandbox.document = previousDocument
  }
})

test('reveal expands the overflow control and scrolls to a deep session row', () => {
  const tree = new Map()
  const header = makeTreeRow('workspace:deep-ws', { 'aria-expanded': 'true' })
  const row = makeTreeRow('session:deep-session')
  const overflow = makeTreeRow('overflow:deep-ws', { 'aria-expanded': 'false' })
  overflow.onClick = () => {
    overflow.setAttribute('aria-expanded', 'true')
    tree.set('session:deep-session', row)
  }
  tree.set('workspace:deep-ws', header)
  tree.set('overflow:deep-ws', overflow)
  const previousDocument = sandbox.document
  sandbox.document = createTreeDocument(tree)
  try {
    locate.revealInWorkspace('deep-session', 'deep-ws', [
      { workspaceId: 'deep-ws', path: 'E:\\deep', sessionIds: ['deep-session'] },
    ])
    while (scheduledTimers.length > 0) {
      const next = scheduledTimers.shift()
      next()
    }
    assert.equal(overflow.clicks, 1)
    assert.equal(row.scrolls.length, 1)
    assert.ok(row.animations >= 1)
    assert.ok(header.animations >= 1)
    // Duplicate requests within one animation coalesce.
    locate.revealInWorkspace('deep-session', 'deep-ws', [])
    assert.equal(scheduledTimers.length, 0)
  } finally {
    locate.cancelWorkspaceReveal()
    sandbox.document = previousDocument
  }
})

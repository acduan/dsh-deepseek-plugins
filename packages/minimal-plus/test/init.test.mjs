// Exercises the DSH-native `/init` command against the 0.3.0-rc.4 seams:
// ctx.commands.register + ctx.fs (resolve/stat/listDir/readBytes/writeText).

import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'

const { apply, name, renderAgentsMd } = await import('../init.js')

const WORKSPACE = path.resolve('project-root')
const ENTRY_NAMES = ['package.json', 'README.md', 'src', 'tests', '.git', 'node_modules']

function makeFs({ names = ENTRY_NAMES, files = {}, existingAgents = false } = {}) {
  const state = { existingAgents, written: undefined }
  const entries = names.map((n) => ({
    name: n,
    type: n === 'src' || n === 'tests' || n === '.git' || n === 'node_modules' ? 'directory' : 'file',
    target: { targetKey: n, displayPath: n },
  }))
  const target = (key) => ({ targetKey: key, displayPath: key })
  const fs = {
    resolve: async (input) => target(input),
    stat: async (t) => {
      if (t.displayPath === 'AGENTS.md') return state.existingAgents ? { type: 'file', version: 1 } : undefined
      return { type: 'directory', version: 1 }
    },
    listDir: async () => entries,
    readBytes: async (t) => Buffer.from(files[t.displayPath] ?? '', 'utf8'),
    writeText: async (t, content, expected, signal, policy) => {
      if (policy?.mode === 'read-only') throw Object.assign(new Error('denied'), { code: 'FS_SANDBOX_DENIED' })
      state.written = { target: t.displayPath, content, expected, policy }
      state.existingAgents = true
      return { operation: 'create', version: 2, before: null, after: content }
    },
  }
  return { fs, state }
}

function harness(options = {}) {
  const { fs, state } = makeFs(options)
  const session = { id: 's1', header: { cwd: WORKSPACE } }
  let registration
  const scope = {
    commands: { register: (definition) => { registration = definition; return () => {} } },
    effect: (fn) => fn(),
  }
  const ctx = {
    inject: (names, fn) => fn(scope),
    get: (service) => {
      if (service === 'fs') return fs
      if (service === 'sandboxPolicy') return {
        resolve: subject => {
          assert.equal(subject.session, session)
          return { mode: options.mode ?? 'workspace-write', workspaceRoot: WORKSPACE }
        },
      }
      if (service === 'workingDirectory') return { get: () => WORKSPACE }
      return undefined
    },
  }
  apply(ctx)
  assert.ok(registration, 'apply must register a command')
  return { registration, state, invoke: (rawInput) => registration.handler({ rawInput, agent: { id: 's1', session }, signal: { throwIfAborted() {} } }) }
}

test('sending /init without arguments uses the session workspace, not the host cwd', async () => {
  const { state, invoke } = harness()
  assert.equal((await invoke()).kind, 'success')
  assert.deepEqual(state.written.policy, { mode: 'workspace-write', workspaceRoot: WORKSPACE })
})

test('a read-only denial is returned as a command result, not a gateway exception', async () => {
  const { state, invoke } = harness({ mode: 'read-only' })
  const result = await invoke('')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /只读/)
  assert.equal(state.written, undefined)
})

test('the plugin declares the command-init name', () => {
  assert.equal(name, 'command-init')
})

test('rendered skeleton is DSH-oriented and keeps the review warnings', () => {
  const text = renderAgentsMd({
    projectName: 'demo',
    workspace: WORKSPACE,
    stack: 'Node.js + pnpm 工作区',
    summary: 'A demo project.',
    commands: ['- test：`pnpm test`'],
    directories: ['src', 'tests'],
  })
  for (const marker of [
    '# demo 项目说明', '## DSH 使用约定', '极简+ · 执行效率守卫',
    '技能按需加载', '/compact', 'protectedPaths', '## 常用命令',
    'pnpm install', '## 目录与职责', '## 禁区', '## 完成标准', '待补充',
  ]) {
    assert.ok(text.includes(marker), `skeleton must include ${marker}`)
  }
})

test('apply registers /init with a usage hint', () => {
  const { registration } = harness()
  assert.equal(registration.name, 'init')
  assert.match(registration.description, /AGENTS\.md/)
  assert.equal(registration.input.hint, '[目录] [--force]')
})

test('the handler writes a DSH AGENTS.md skeleton for a Node project', async () => {
  const { state, invoke } = harness({
    files: {
      'package.json': JSON.stringify({ name: 'demo', scripts: { test: 'node --test', build: 'tsc' } }),
      'README.md': '# Demo\n\nA demo project for DSH.\n',
    },
  })
  const result = await invoke('')
  assert.equal(result.kind, 'success')
  assert.equal(state.written.target, 'AGENTS.md')
  assert.deepEqual(state.written.expected, { kind: 'createIfAbsent' })
  assert.match(result.text, /技术栈：Node\.js（demo）/)
  assert.match(state.written.content, /A demo project for DSH\./)
  assert.match(state.written.content, /`npm test`/)
})

test('an existing AGENTS.md is not overwritten without --force', async () => {
  const { state, invoke } = harness({ existingAgents: true })
  const first = await invoke('')
  assert.equal(first.kind, 'error')
  assert.match(first.text, /--force/)
  assert.equal(state.written, undefined)
})

test('--force overwrites an existing AGENTS.md unconditionally', async () => {
  const { state, invoke } = harness({ existingAgents: true })
  const result = await invoke('--force')
  assert.equal(result.kind, 'success')
  assert.equal(state.written.expected, undefined)
})

test('a target outside the workspace is refused', async () => {
  const { state, invoke } = harness()
  const result = await invoke('../elsewhere')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /工作区外/)
  assert.equal(state.written, undefined)
})

test('a missing filesystem is reported as an error', async () => {
  let registration
  const scope = { commands: { register: (d) => { registration = d } }, effect: (fn) => fn() }
  const ctx = { inject: (names, fn) => fn(scope), get: () => undefined }
  apply(ctx)
  const result = await registration.handler({ rawInput: '', agent: { id: 's1' }, signal: { throwIfAborted() {} } })
  assert.equal(result.kind, 'error')
  assert.match(result.text, /文件系统/)
})

test('invalid arguments are rejected with the usage line', async () => {
  const { invoke } = harness()
  const result = await invoke('one two --force')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /Usage: \/init/)
})

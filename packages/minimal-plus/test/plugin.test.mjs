// Exercises the Host half (focus-guard) against the 0.3.0-rc.4 event contract:
// 'tools/pre-execute'(exec, next) => Promise<PreToolDecision>.

import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'

const { apply, name } = await import('../index.js')

const ALLOW = { kind: 'allow' }

function harness(config = {}, workspace = path.resolve('workspace-root')) {
  let handler
  const logs = []
  const workingDirectory = { get: () => workspace }
  const ctx = {
    on: (event, fn) => {
      if (event === 'tools/pre-execute') handler = fn
      return () => {}
    },
    get: (service) => (service === 'workingDirectory' ? workingDirectory : undefined),
  }
  const original = console.log
  console.log = (...parts) => logs.push(parts.join(' '))
  try {
    apply(ctx, config)
  } finally {
    console.log = original
  }
  assert.ok(typeof handler === 'function', 'apply must register tools/pre-execute')
  return {
    logs,
    workspace,
    async run(toolName, args, agent = { id: 'session-1' }) {
      const exec = {
        name: toolName,
        arguments: args,
        agent,
        host: undefined,
        signal: undefined,
      }
      const previous = console.log
      console.log = (...parts) => logs.push(parts.join(' '))
      try {
        return await handler(exec, async () => ALLOW)
      } finally {
        console.log = previous
      }
    },
  }
}

const inside = (h, file) => path.join(h.workspace, file)
const outside = (h, file) => path.join(h.workspace, '..', 'elsewhere', file)

test('the plugin declares the focus-guard name', () => {
  assert.equal(name, 'focus-guard')
})

test('a write tool inside the workspace is allowed', async () => {
  const h = harness()
  assert.deepEqual(await h.run('write', { file_path: inside(h, 'a.txt') }), ALLOW)
})

test('a write tool outside the workspace is denied', async () => {
  const h = harness()
  const decision = await h.run('write', { file_path: outside(h, 'a.txt') })
  assert.equal(decision.kind, 'deny')
  assert.match(decision.reason, /超出本次任务允许的改动范围/)
})

test('a protected path is denied even inside the workspace', async () => {
  const h = harness()
  const decision = await h.run('edit', { file_path: inside(h, '.env') })
  assert.equal(decision.kind, 'deny')
  assert.match(decision.reason, /禁止修改受保护路径/)
})

test('allowPaths permits an otherwise outside target', async () => {
  const h = harness({ allowPaths: ['../elsewhere'] })
  assert.deepEqual(await h.run('write', { file_path: outside(h, 'a.txt') }), ALLOW)
})

test('verify commands are counted per session and denied past the budget', async () => {
  const h = harness({ maxVerifyRuns: 2 })
  assert.deepEqual(await h.run('pwsh', { command: 'pnpm run test' }), ALLOW)
  assert.deepEqual(await h.run('pwsh', { command: 'npm run build' }, { id: 'session-1' }), ALLOW)
  const third = await h.run('pwsh', { command: 'pnpm run test' }, { id: 'session-1' })
  assert.equal(third.kind, 'deny')
  assert.match(third.reason, /验证额度已用完/)
  // A different session starts with a fresh budget.
  assert.deepEqual(await h.run('pwsh', { command: 'pnpm run test' }, { id: 'session-2' }), ALLOW)
})

test('a custom verify pattern replaces the default list', async () => {
  const h = harness({ maxVerifyRuns: 0, verifyPatterns: ['\\bCHECKME\\b'] })
  const decision = await h.run('pwsh', { command: 'CHECKME now' })
  assert.equal(decision.kind, 'deny')
  assert.deepEqual(await h.run('pwsh', { command: 'pnpm run test' }), ALLOW)
})

test('logOnly reports but never denies', async () => {
  const h = harness({ logOnly: true, maxVerifyRuns: 0 })
  assert.deepEqual(await h.run('pwsh', { command: 'pnpm run test' }), ALLOW)
  assert.deepEqual(await h.run('write', { file_path: outside(h, 'a.txt') }), ALLOW)
  assert.ok(h.logs.some((line) => line.includes('WOULD DENY:')))
})

test('shell writes outside the workspace are denied; reads are not policed', async () => {
  const h = harness()
  const denied = await h.run('pwsh', { command: `Set-Content "${outside(h, 'a.txt')}" "x"` })
  assert.equal(denied.kind, 'deny')
  assert.match(denied.reason, /超出本次任务允许的改动范围/)
  assert.deepEqual(await h.run('pwsh', { command: `Set-Content "${inside(h, 'a.txt')}" "x"` }), ALLOW)
  assert.deepEqual(await h.run('pwsh', { command: `Get-Content "${outside(h, 'a.txt')}"` }), ALLOW)
})

test('guardShellWrites: false disables only the shell path check', async () => {
  const h = harness({ guardShellWrites: false })
  assert.deepEqual(await h.run('pwsh', { command: `Set-Content "${outside(h, 'a.txt')}" "x"` }), ALLOW)
})

test('an internal error passes the call through', async () => {
  let handler
  const ctx = {
    on: (event, fn) => { if (event === 'tools/pre-execute') handler = fn },
    get: () => {
      throw new Error('service lookup exploded')
    },
  }
  const original = console.log
  console.log = () => {}
  try {
    apply(ctx, {})
    assert.deepEqual(await handler({ name: 'pwsh', arguments: {}, agent: { id: 's' } }, async () => ALLOW), ALLOW)
  } finally {
    console.log = original
  }
})

test('a non-writing, non-shell tool is simply allowed', async () => {
  const h = harness()
  assert.deepEqual(await h.run('read_image', { file_path: outside(h, 'a.png') }), ALLOW)
})

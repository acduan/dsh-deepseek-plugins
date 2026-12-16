// Exercises the Host half that registers the packaged Computer Use rules as a
// scoped, on-demand skill. The fixture mirrors the installed package layout so
// the test does not depend on the Desktop ASAR.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const { apply, computerUseAssetPath, inject, name } = await import('../index.js')

const RULES = '# Computer use rules\n\nLoad before acting.\n'

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-minimal-plus-cua-'))
  const packageDir = path.join(root, 'node_modules', '@deepseek-ai', 'dsh-cua')
  fs.mkdirSync(path.join(packageDir, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(root, 'package.json'), '{}')
  fs.writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-cua', version: '0.0.0' }))
  fs.writeFileSync(path.join(packageDir, 'assets', 'computer-use.md'), RULES)
  return { root, packageDir, installAnchor: path.join(root, 'package.json') }
}

function fakeContext(installAnchor) {
  const registered = []
  const warnings = []
  return {
    registered,
    warnings,
    ctx: {
      get: (service) => service === 'profileContext' ? { installAnchor } : undefined,
      skills: { register: (skill) => registered.push(skill) },
      logger: { warn: (...args) => warnings.push(args.join(' ')) },
    },
  }
}

test('the plugin declares the expected name and skills injection', () => {
  assert.equal(name, 'minimal-plus-skills')
  assert.deepEqual(inject, ['skills'])
})

test('computerUseAssetPath resolves the installed CUA package asset', (t) => {
  const { root, packageDir, installAnchor } = fixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const { ctx } = fakeContext(installAnchor)
  assert.equal(computerUseAssetPath(ctx), path.join(packageDir, 'assets', 'computer-use.md'))
})

test('apply registers the computer-use rules as a scoped on-demand skill', (t) => {
  const { root, installAnchor } = fixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const { ctx, registered, warnings } = fakeContext(installAnchor)
  apply(ctx)
  assert.equal(registered.length, 1)
  assert.equal(warnings.length, 0)
  const skill = registered[0]
  assert.equal(skill.name, 'computer-use')
  assert.equal(skill.provider, 'dsh-cua')
  assert.equal(skill.source, 'runtime')
  assert.equal(skill.content, RULES.trimEnd())
  assert.ok(skill.description.includes('cua'))
  assert.equal(skill.invocation, undefined, 'registry defaults allow both user /computer-use and model skill loading')
})

test('a missing asset logs a warning instead of breaking the preset', (t) => {
  const { root, packageDir, installAnchor } = fixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.rmSync(path.join(packageDir, 'assets', 'computer-use.md'))
  const { ctx, registered, warnings } = fakeContext(installAnchor)
  assert.doesNotThrow(() => apply(ctx))
  assert.equal(registered.length, 0)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /computer-use skill unavailable/)
})

// Validates the composition declared in cordis.patch.yml without activating it.
// The built-in `minimal` preset is the reference for the shell/compaction core.

import assert from 'node:assert/strict'
import { apply } from '../index.js'
import { protocol } from '../protocol.js'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const patchPath = path.join(packageRoot, 'cordis.patch.yml')
const require = createRequire(import.meta.url)

function loadYaml() {
  const candidates = [
    path.join(process.env.DSH_PROFILE_DIR ?? '', 'node_modules', 'js-yaml'),
    path.join(os.homedir(), '.dsh', 'profiles', 'desktop', 'node_modules', 'js-yaml'),
    'js-yaml',
  ]
  for (const candidate of candidates) {
    try {
      return require(candidate)
    } catch {
      // Try the next candidate.
    }
  }
  return undefined
}

const yaml = loadYaml()

function parsePatch(text) {
  const JsExpr = new yaml.Type('tag:yaml.org,2002:js', {
    kind: 'scalar',
    resolve: (data) => typeof data === 'string' && data.length > 0,
    construct: (data) => ({ __jsExpr: data }),
  })
  return yaml.load(text, { schema: yaml.DEFAULT_SCHEMA.extend([JsExpr]) })
}

function patchDoc() {
  return parsePatch(fs.readFileSync(patchPath, 'utf8'))
}

function preset() {
  const row = patchDoc()[0].insert.find((item) => item.id === 'preset-minimal-plus')
  assert.ok(row, 'preset-minimal-plus row must be declared')
  return row
}

function plugin(id) {
  return preset().config.plugins.find((item) => item.id === id)
}

function installationAnchor() {
  if (!process.env.DSH_INSTALL_DIR) return undefined
  const anchor = path.join(process.env.DSH_INSTALL_DIR, 'package.json')
  try {
    fs.statSync(anchor)
    return anchor
  } catch {
    return undefined // ASAR is opaque to plain Node; run with ELECTRON_RUN_AS_NODE=1 to check it.
  }
}

test('the manifest declares a local bundle for the running DSH', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'))
  assert.equal(manifest.name, '@local/dsh-minimal-plus')
  assert.equal(manifest.private, true)
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.engines.dsh, '^0.3.0-rc.4 || ^0.4.0-rc.1')
  const anchor = installationAnchor()
  if (anchor) {
    const { satisfies } = createRequire(anchor)('semver')
    const { version } = JSON.parse(fs.readFileSync(anchor, 'utf8'))
    assert.ok(satisfies(version, manifest.engines.dsh), `Unsupported DSH ${version}`)
  }
  assert.equal(manifest.exports['.'], './feedback.js')
  assert.equal(manifest.exports['./guard'], './index.js')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.exports['./init'], './init.js')
  assert.equal(manifest.exports['./icon'], './icon.svg')
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json')
  for (const pattern of ['index.js', 'init.js', 'memory.js', 'experience.js', 'execution.js', 'workflow.js', 'protocol.js', 'policy.js', 'cordis.patch.yml', 'locale/*.json', 'docs', 'icon.svg', 'README.md']) {
    assert.ok(manifest.files.includes(pattern), `files must include ${pattern}`)
  }
  for (const file of [
    'index.js', 'init.js', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json',
    'docs/DETAIL.md', 'docs/AGENTS.md', 'icon.svg', 'README.md',
  ]) {
    assert.ok(fs.existsSync(path.join(packageRoot, file)), `package must contain ${file}`)
  }
})

test('the patch inserts one independent preset and never touches built-in minimal', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const doc = patchDoc()
  assert.equal(doc.length, 1)
  assert.deepEqual(Object.keys(doc[0]), ['insert'])
  assert.deepEqual(doc[0].insert.map((row) => row.id), ['minimal-plus-feedback', 'preset-minimal-plus'])
  const config = preset().config
  assert.equal(preset().name, '@deepseek-ai/dsh-agent-preset')
  assert.equal(config.id, 'minimal-plus')
  assert.equal(config.name, '极简+ · 执行效率守卫')
  assert.equal(config.order, 6)
  assert.ok(!JSON.stringify(doc).includes('id: preset-minimal'), 'must not override preset-minimal')
})

test('the preset adds native skills without enabling unrelated tools', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const ids = preset().config.plugins.map((row) => row.id)
  assert.deepEqual(ids, [
    'persona', 'tool-fs', 'skill-filesystem', 'tool-skill', 'agent-instructions', 'focus-guard', 'command-init', 'compaction', 'persistent-shell',
  ])
  for (const absent of [
    'tool-ask-user', 'planning', 'plan-mode',
    'minimal-plus-skills', 'tool-bash', 'tool-pwsh', 'tool-fs-search', 'tool-web',
    'tool-jobs', 'tool-schedule', 'tool-todo', 'delegation', 'tool-plugin-manager',
    'tool-cordis', 'tool-office',
  ]) {
    assert.ok(!ids.includes(absent), `minimal-plus must not mount ${absent}`)
  }
  assert.deepEqual(plugin('tool-fs').config, { read: false, readImage: true, write: false, edit: false })
})

test('only the guard registers the complete minimal prompt', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const config = plugin('persona').config
  assert.equal(plugin('persona').name, '@deepseek-ai/dsh-persona')
  assert.equal(config.complete, undefined)
  assert.equal(config.includeRuntimeContext, false)
  assert.equal(config.prefix, 'You are a helpful software engineer assistant.')
  const sections = []
  apply({on() {}, inject() {}, systemPrompt:{section:section => sections.push(section)}}, plugin('focus-guard').config)
  assert.equal(sections.length, 1)
  assert.equal(sections[0].complete, true)
  assert.equal(sections[0].text, `${config.prefix}\n${protocol}`)
  assert.ok(sections[0].text.length <= 550)
  t.diagnostic(`System prompt characters: 3854 (historical) → ${sections[0].text.length} (offline)`)
})

test('project instructions and the hard guard are wired with expected defaults', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const instructions = plugin('agent-instructions')
  assert.equal(instructions.name, '@deepseek-ai/dsh-agent-instructions')
  assert.equal(instructions.config.maxBytes, 65536)

  const guard = plugin('focus-guard')
  assert.equal(guard.name, '@local/dsh-minimal-plus/guard')
  assert.deepEqual(guard.config, {
    completeIdentity: plugin('persona').config.prefix,
    logOnly: false,
    failureLimit: 2,
    autoMemory: true,
    allowPaths: [],
    protectedPaths: ['.git', '.env'],
    guardShellWrites: true,
  })

  const init = plugin('command-init')
  assert.equal(init.name, '@local/dsh-minimal-plus/init')
  assert.equal(init.config, undefined, 'the /init command needs no row config')
})

test('use native default skill roots and a compact catalog without /plan or Computer Use', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  assert.deepEqual(plugin('skill-filesystem'), {id:'skill-filesystem',name:'@deepseek-ai/dsh-skill-filesystem'})
  assert.equal(plugin('tool-skill').name, '@deepseek-ai/dsh-tool-skill')
  assert.deepEqual(plugin('tool-skill').config, {catalogDescriptionMaxLength:80})
  const text = fs.readFileSync(patchPath, 'utf8')
  for (const removed of ['dsh-tool-ask-user', 'dsh-plan-mode', 'dsh-cua']) {
    assert.ok(!text.includes(removed), `patch must not reference ${removed}`)
  }
})

test('minimal core rows still match the shipped minimal preset', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const anchor = installationAnchor()
  if (anchor === undefined) return t.skip('installed preset is inside an app.asar; run with ELECTRON_RUN_AS_NODE=1')
  const shipped = parsePatch(fs.readFileSync(
    path.resolve(process.env.DSH_INSTALL_DIR, '..', 'dsh-web-app', 'presets', 'minimal.patch.yml'), 'utf8',
  ))[0].insert.find((row) => row.id === 'preset-minimal').config
  const minimal = (id) => shipped.plugins.find((item) => item.id === id)
  assert.deepEqual(plugin('tool-fs'), minimal('tool-fs'))
  assert.deepEqual(plugin('compaction'), minimal('compaction'))
  const expectedShell = minimal('persistent-shell')
  expectedShell.config.find(row => row.id === 'terminal-pwsh').config.shellArgs = ['-NoLogo','-NoProfile','-NonInteractive']
  assert.deepEqual(plugin('persistent-shell'), expectedShell)
  assert.equal(plugin('persona').config.prefix.split('\n')[0], minimal('persona').config.prefix)
})

test('the persistent shell keeps only the platform terminal tool', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const shell = plugin('persistent-shell')
  assert.equal(shell.group, true)
  assert.deepEqual(shell.isolate, { terminals: true })
  const ids = shell.config.map((row) => row.id)
  assert.deepEqual(ids, ['pty', 'terminal-bash', 'persistent-bash', 'terminal-pwsh', 'persistent-pwsh'])
  const byId = (id) => shell.config.find((row) => row.id === id)
  assert.equal(byId('persistent-bash').disabled.__jsExpr, "process.platform === 'win32'")
  assert.equal(byId('terminal-bash').disabled.__jsExpr, "process.platform === 'win32'")
  assert.equal(byId('persistent-pwsh').disabled.__jsExpr, "process.platform !== 'win32'")
  assert.equal(byId('terminal-pwsh').disabled.__jsExpr, "process.platform !== 'win32'")
  assert.equal(byId('terminal-pwsh').config.shellDialect, 'pwsh')
  assert.deepEqual(byId('terminal-pwsh').config.shellArgs,['-NoLogo','-NoProfile','-NonInteractive'])
  for (const id of ['terminal-bash', 'persistent-bash', 'terminal-pwsh', 'persistent-pwsh']) {
    assert.equal(byId(id).config.timeoutMs, 300000)
  }
})

test('release version, preset title and command summaries stay in sync', () => {
  const read = file => fs.readFileSync(path.join(packageRoot, file), 'utf8')
  const manifest = JSON.parse(read('package.json'))
  const { title } = JSON.parse(read('locale/zh.json')).meta
  assert.ok(manifest.files.includes('CHANGELOG.md'))
  for (const file of ['README.md', 'docs/DETAIL.md', 'CHANGELOG.md']) {
    const content = read(file)
    assert.ok(content.startsWith(`# ${title}`), file)
    assert.ok(content.includes(`v${manifest.version}`), file)
  }
  const summaries = ['zh', 'en'].map(locale => JSON.parse(read(`locale/${locale}.json`)).meta.description)
  for (const summary of [...summaries, read('docs/DETAIL.md'), read('README.md')]) {
    assert.doesNotMatch(summary,/\/delivery-(?:status|benefit)/)
    for (const command of ['/init', '/delivery-monitor']) {
      assert.ok(summary.includes(command), `missing ${command}`)
    }
  }
  if (yaml) assert.equal(preset().config.name, title)
})

test('locale, detail document, AGENTS template and icon are valid', () => {
  for (const locale of ['zh', 'en']) {
    const data = JSON.parse(fs.readFileSync(path.join(packageRoot, 'locale', `${locale}.json`), 'utf8'))
    assert.ok(data.meta.title.length > 0)
    assert.ok(data.meta.description.length > 0)
    assert.equal(data.meta.detail, 'docs/DETAIL.md')
    assert.ok(fs.existsSync(path.join(packageRoot, data.meta.detail)))
  }
  const detail = fs.readFileSync(path.join(packageRoot, 'docs', 'DETAIL.md'), 'utf8')
  assert.match(detail, /改动范围/)
  assert.match(detail, /验证次数/)
  const template = fs.readFileSync(path.join(packageRoot, 'docs', 'AGENTS.md'), 'utf8')
  for (const heading of ['常用命令', '目录与职责', '禁区', '完成标准']) {
    assert.ok(template.includes(`## ${heading}`), `AGENTS template must include ${heading}`)
  }
  const svg = fs.readFileSync(path.join(packageRoot, 'icon.svg'), 'utf8')
  assert.match(svg, /^<svg[^>]*width="36"[^>]*height="36"[^>]*viewBox="0 0 36 36"/)
  for (const forbidden of ['<script', '<style', '<text', '<image', '<foreignObject', 'onload=', 'href=']) {
    assert.ok(!svg.includes(forbidden), `icon must not contain ${forbidden}`)
  }
  assert.ok(fs.statSync(path.join(packageRoot, 'icon.svg')).size <= 256 * 1024)
})

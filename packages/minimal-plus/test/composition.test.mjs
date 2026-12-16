// Validates the composition declared in `cordis.patch.yml` without activating it.
//
// The built-in `minimal` preset is the reference: the minimal core rows must
// stay equivalent, while skills, /plan and Computer Use are added on top.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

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

function loaderContext(installAnchor) {
  return { get: (name) => name === 'profileContext' ? { installAnchor } : undefined }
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

test('the manifest declares a local bundle and the expected exports', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'))
  assert.equal(manifest.name, '@local/dsh-minimal-plus')
  assert.equal(manifest.private, true)
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.exports['.'], './index.js')
  assert.equal(manifest.exports['./icon'], './icon.svg')
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json')
  assert.match(manifest.engines.dsh, /^\^0\.3\.0-rc\.2$/)
  for (const pattern of ['index.js', 'cordis.patch.yml', 'locale/*.json', 'icon.svg', 'README.md']) {
    assert.ok(manifest.files.includes(pattern), `files must include ${pattern}`)
  }
  for (const file of ['index.js', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'icon.svg', 'README.md']) {
    assert.ok(fs.existsSync(path.join(packageRoot, file)), `package must contain ${file}`)
  }
})

test('the patch inserts one independent preset and does not touch built-in minimal', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const doc = patchDoc()
  assert.equal(doc.length, 1)
  assert.deepEqual(Object.keys(doc[0]), ['insert'])
  const rows = doc[0].insert
  assert.deepEqual(rows.map((row) => row.id), ['preset-minimal-plus'])
  const config = rows[0].config
  assert.equal(rows[0].name, '@deepseek-ai/dsh-agent-preset')
  assert.equal(config.id, 'minimal-plus')
  assert.equal(config.name, '极简+')
  assert.equal(config.order, 6, 'after the five shipped presets (standard, chat, ptc, minimal, cordis)')
  assert.ok(!JSON.stringify(doc).includes('id: preset-minimal'), 'must not override preset-minimal')
})

test('minimal core rows match the built-in minimal preset', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const anchor = installationAnchor()
  if (anchor === undefined) return t.skip('installed preset is inside an app.asar; run with ELECTRON_RUN_AS_NODE=1')
  const shipped = parsePatch(fs.readFileSync(
    path.resolve(process.env.DSH_INSTALL_DIR, '..', 'dsh-web-app', 'presets', 'minimal.patch.yml'), 'utf8',
  ))[0].insert.find((row) => row.id === 'preset-minimal').config
  const minimal = (id) => shipped.plugins.find((item) => item.id === id)
  assert.deepEqual(plugin('tool-fs'), minimal('tool-fs'))
  assert.deepEqual(plugin('persistent-shell'), minimal('persistent-shell'))
  assert.deepEqual(plugin('compaction'), minimal('compaction'))
  // Same persona text and runtime-context suppression; `complete` is removed so
  // conditional /plan and CUA instructions can still be contributed.
  assert.deepEqual(plugin('persona').config, { prefix: minimal('persona').config.prefix, includeRuntimeContext: false })
})

test('the preset keeps the minimal tool surface and adds only the requested capabilities', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const ids = preset().config.plugins.map((row) => row.id)
  assert.deepEqual(ids, [
    'persona', 'tool-fs', 'skill-filesystem', 'tool-skill', 'minimal-plus-skills',
    'tool-ask-user', 'planning', 'compaction', 'persistent-shell',
  ])
  for (const absent of [
    'tool-bash', 'tool-pwsh', 'tool-fs-search', 'tool-web', 'tool-jobs', 'tool-schedule',
    'tool-todo', 'delegation', 'tool-plugin-manager', 'tool-cordis', 'tool-office',
  ]) {
    assert.ok(!ids.includes(absent), `minimal-plus must not mount standard tool row ${absent}`)
  }
  assert.deepEqual(plugin('tool-fs').config, { read: false, readImage: true, write: false, edit: false })
})

test('skills are discovered through the standard filesystem provider and loader', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const row = plugin('skill-filesystem')
  assert.equal(row.name, '@deepseek-ai/dsh-skill-filesystem')
  assert.equal(row.config.customSkillDirs.length, 1)
  assert.equal(plugin('tool-skill').name, '@deepseek-ai/dsh-tool-skill')
  assert.equal(plugin('tool-ask-user').name, '@deepseek-ai/dsh-tool-ask-user')
  assert.equal(plugin('minimal-plus-skills').name, '@local/dsh-minimal-plus')
})

test('the bundled skills expression resolves from profileContext, not DSH_INSTALL_DIR', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-minimal-plus-skills-'))
  try {
    const installAnchor = path.join(root, 'package.json')
    const packageDir = path.join(root, 'node_modules', '@deepseek-ai', 'dsh-agent-preset')
    const skillsDir = path.join(packageDir, 'skills')
    fs.mkdirSync(path.join(skillsDir, 'dsh-doc'), { recursive: true })
    fs.writeFileSync(installAnchor, '{}')
    fs.writeFileSync(path.join(packageDir, 'package.json'), '{}')
    const expression = plugin('skill-filesystem').config.customSkillDirs[0].__jsExpr
    // Desktop supplies the anchor through Cordis, not through process.env.
    const desktopProcess = { env: {}, getBuiltinModule: process.getBuiltinModule }
    const evaluate = new Function('process', 'ctx', `return (${expression})`)
    const resolved = evaluate(desktopProcess, loaderContext(installAnchor))
    assert.equal(path.normalize(resolved), path.normalize(skillsDir))
    assert.ok(fs.readdirSync(resolved).includes('dsh-doc'))
    const staleEnvironment = { ...desktopProcess, env: { DSH_INSTALL_DIR: path.join(root, 'old-install') } }
    assert.equal(evaluate(staleEnvironment, loaderContext(installAnchor)), resolved)
  } finally {
    assert.ok(path.basename(root).startsWith('dsh-minimal-plus-skills-'))
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()))
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the real bundled skills directory is reachable from the installed anchor', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const anchor = installationAnchor()
  if (anchor === undefined) return t.skip('installed preset is inside an app.asar; run with ELECTRON_RUN_AS_NODE=1')
  const expression = plugin('skill-filesystem').config.customSkillDirs[0].__jsExpr
  const resolved = new Function('process', 'ctx', `return (${expression})`)(
    process, loaderContext(anchor),
  )
  assert.ok(fs.existsSync(resolved), `skills dir must exist: ${resolved}`)
  assert.ok(fs.readdirSync(resolved).includes('dsh-doc'), 'dsh-doc must be discoverable')
})

test('/plan is wired as an isolated plan-mode group with review guidance', (t) => {
  if (yaml === undefined) return t.skip('js-yaml not resolvable from this profile')
  const group = plugin('planning')
  assert.equal(group.name, 'cordis:group')
  assert.equal(group.group, true)
  assert.deepEqual(group.isolate, { planMode: true })
  assert.deepEqual(group.config.map((row) => row.id), ['plan-mode'])
  const row = group.config[0]
  assert.equal(row.name, '@deepseek-ai/dsh-plan-mode')
  assert.match(row.config.section, /exit_plan_mode/)
  assert.match(row.config.section, /Explore first/)
  assert.ok(!preset().config.plugins.some((item) => item.id === 'plan-mode'), 'plan-mode must live only inside the isolated group')
})

test('persistent shell keeps only the platform terminal tool', (t) => {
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
  for (const id of ['terminal-bash', 'persistent-bash', 'terminal-pwsh', 'persistent-pwsh']) {
    assert.equal(byId(id).config.timeoutMs, 300000)
  }
})

test('the locale and icon resources are valid and self-contained', () => {
  for (const locale of ['zh', 'en']) {
    const data = JSON.parse(fs.readFileSync(path.join(packageRoot, 'locale', `${locale}.json`), 'utf8'))
    assert.ok(data.meta.title.length > 0)
    assert.ok(data.meta.description.length > 0)
    assert.equal(data.meta.detail, undefined, 'README fallback is enough; no detail document is declared')
  }
  const svg = fs.readFileSync(path.join(packageRoot, 'icon.svg'), 'utf8')
  assert.match(svg, /^<svg[^>]*width="36"[^>]*height="36"[^>]*viewBox="0 0 36 36"/)
  for (const forbidden of ['<script', '<style', '<text', '<image', '<foreignObject', 'onload=', 'href=']) {
    assert.ok(!svg.includes(forbidden), `icon must not contain ${forbidden}`)
  }
  assert.ok(fs.statSync(path.join(packageRoot, 'icon.svg')).size <= 256 * 1024)
})

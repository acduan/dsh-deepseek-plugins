import path from 'node:path'
import { lstat } from 'node:fs/promises'
import { risk } from './policy.js'
import { directQuestion, documentRequest, isDevelopment } from './protocol.js'
import { randomUUID } from 'node:crypto'
import { collectEvidence, experienceFile, experienceText, hints, parseExperience } from './experience.js'
import { scriptOf } from './execution.js'

const begin = '<!-- delivery-guard:begin -->'
const end = '<!-- delivery-guard:end -->'
const stacks = new Map([
  ['pom.xml', 'Maven'], ['build.gradle', 'Gradle'], ['build.gradle.kts', 'Gradle'],
  ['package.json', 'Node.js'], ['pyproject.toml', 'Python'], ['requirements.txt', 'Python'],
  ['Cargo.toml', 'Rust'], ['go.mod', 'Go'], ['global.json', '.NET'],
])
const checks = new Map([
  ['mvn test', 'Maven'], ['mvn verify', 'Maven'], ['mvn clean package', 'Maven'],
  ['./mvnw test', 'Maven'], ['./gradlew test', 'Gradle'], ['gradle test', 'Gradle'],
  ['npm test', 'Node.js'], ['pnpm test', 'Node.js'], ['npm run build', 'Node.js'],
  ['pnpm build', 'Node.js'], ['node --test', 'Node.js'], ['pytest', 'Python'],
  ['python -m pytest', 'Python'], ['cargo test', 'Rust'], ['go test ./...', 'Go'], ['dotnet test', '.NET'],
  ['./mvnw verify', 'Maven'], ['mvn clean verify', 'Maven'], ['mvn package', 'Maven'],
  ['mvnw.cmd test', 'Maven'], ['mvnw.cmd verify', 'Maven'], ['./gradlew build', 'Gradle'],
  ['pnpm run build', 'Node.js'], ['yarn build', 'Node.js'], ['yarn test', 'Node.js'],
])
const code = /\.(?:java|kt|scala|groovy|gradle|[cm]?[jt]sx?|vue|svelte|py|go|rs|cs|c|cpp|h|php|rb|swift|dart)$/i
const assets = [[/\.(?:sql|ddl|pls|pks|pkb)$/i,'数据库'], [/\.(?:cpt|frm|jrxml|jasper|ureport\.xml)$/i,'报表'], [/\.(?:html?|css|scss|less|vue|svelte|jsx|tsx)$/i,'前端'], [/\.java$/i,'Java']]
const assetLabel = file => assets.find(([pattern]) => pattern.test(file))?.[1]
const optOut = /只读|不(?:要|得|允许)?(?:改|写|创建|维护|更新).{0,16}(?:文件|记忆|agents?\.md)|只(?:能)?(?:修改|改动|编辑|写入)|禁止写|read.only|do not (?:write|edit|modify)|only (?:edit|modify)/i

const formats = new Map([['.docx','Word'], ['.xlsx','Excel'], ['.pptx','PowerPoint'], ['.pdf','PDF']])

export function updateBlock(text, labels, results, documents = [], indexed = false) {
  const start = text.indexOf(begin)
  const finish = text.indexOf(end)
  if ((start < 0) !== (finish < 0) || start !== text.lastIndexOf(begin) || finish !== text.lastIndexOf(end) || finish < start) return null
  if (start >= 0 && (!/^<!-- delivery-guard:begin -->\r?$/m.test(text) || !/^<!-- delivery-guard:end -->\r?$/m.test(text))) return null
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const prior = start < 0 ? '' : text.slice(start, finish)
  const lines = new Set(prior.split(/\r?\n/))
  const history = [...formats.values()].filter(format => documents.includes(format) || lines.has(`- ${format} 文档`))
  const commands = [...checks].filter(([cmd, stack]) => labels.includes(stack) &&
    (results.get(cmd) ?? lines.has(`- \`${cmd}\``))).map(([cmd]) => `- \`${cmd}\``)
  const block = [begin, '## 项目记忆（交付守卫自动维护）', `项目标识：${labels.join('、') || '文档工作区'}`,
    ...history.length ? ['根目录曾新增或更新（不代表已验收）：', ...history.map(format => `- ${format} 文档`)] : [],
    ...indexed ? [`项目经验：${experienceFile}（按任务自动选取，不必全文读取）。`] : [],
    ...commands.length ? ['历史执行成功的命令（非当前版本验收结论）：', ...commands] : [], end].join(newline)
  if (start >= 0) return text.slice(0, start) + block + text.slice(finish + end.length)
  return text + (text ? newline.repeat(2) : '') + block + newline
}

function projectFile(file, root) {
  if (typeof file !== 'string') return false
  const relative = path.relative(root, path.resolve(root, file))
  return !path.isAbsolute(relative) && !/(?:^|[\\/])(?:\.\.|\.git|node_modules|target|dist|build|output)(?:[\\/]|$)/i.test(relative) && (code.test(relative) || assetLabel(relative) || stacks.has(relative))
}

function sourceChange(exec, root) {
  const args = exec.arguments ?? {}
  let files = []
  if (exec.name === 'apply_patch') files = [...String(args.input ?? args.patch ?? '').matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map(match => match[1].trim())
  if (/^(write|edit|create_file|fs_write|str_replace)$/.test(exec.name)) files = [args.file_path ?? args.path ?? args.filePath]
  return files.find(file => projectFile(file, root))
}

function shellTarget(exec, root) {
  const args = exec.arguments ?? {}
  if (args.cwd || args.workdir || args.background) return
  const command = scriptOf(exec)
  const match = /(?:\b(?:Set-Content|Add-Content|Out-File)\s+(?:-(?:LiteralPath|FilePath|Path)\s+)?|>>?\s*|\bwriteFile(?:Sync)?\(\s*)['"]?([\p{L}\d_.:\\/-]+)(?=['"\s;|]|$)/iu.exec(command)
  if (!match || !projectFile(match[1], root) || risk('write', {path:match[1]}, root)) return
  return path.resolve(root, match[1])
}

async function snapshot(file) {
  const info = await lstat(file, {bigint:true}).catch(error => { if (error.code !== 'ENOENT') throw error })
  if (info?.isFile()) return `${info.ino}:${info.mtimeNs}:${info.size}`
}

function access(ctx, agent, root) {
  const fs = ctx.get('fs')
  const policy = ctx.get('sandboxPolicy')?.resolve({ session: agent.session })
  if (!fs || !['workspace-write', 'danger-full-access'].includes(policy?.mode) || !root || !path.isAbsolute(root)) return
  if (policy.workspaceRoot && path.relative(policy.workspaceRoot, root)) return
  return {fs, policy, root}
}

async function workspace(ctx, agent, signal, root) {
  const scope = access(ctx, agent, root)
  if (!scope) return
  const {fs, policy} = scope
  const target = await fs.resolve('AGENTS.md', { cwd: root, signal })
  const filename = path.join(root, 'AGENTS.md')
  if (path.relative(filename, fs.processPath(target))) return
  const entries = await fs.listDir(await fs.resolve(root, { cwd: root, signal }), signal)
  const files = entries.filter(entry => entry.type === 'file')
  return { fs, target, policy, files, filename }
}

async function readExperience({fs, root}, signal) {
  const filename = path.join(root, experienceFile)
  const local = await lstat(filename).catch(error => { if (error.code !== 'ENOENT') throw error })
  if (local && (!local.isFile() || local.nlink !== 1 || !local.size || local.size > 8192)) return
  const target = await fs.resolve(experienceFile, {cwd:root, signal})
  if (path.relative(filename, fs.processPath(target))) return
  if (!local) return {target, keys:new Set(), text:'', expected:{kind:'createIfAbsent'}}
  const info = await fs.stat(target, signal)
  if (!info?.version) return
  const text = await fs.readText(target, signal)
  const keys = parseExperience(text)
  if (keys) return {target, keys, text, expected:{kind:'replaceIfVersion', version:info.version}}
}

async function saveExperience(directory, state, signal) {
  const exists = directory.files.some(file => file.name === experienceFile)
  if (!state.evidence.size && !exists) {
    state.detail = state.candidates.size ? '证据不足，未创建经验文件' : '未识别可记录的项目经验'
    return false
  }
  const record = await readExperience({...directory, root:state.root}, signal)
  if (!record) { state.detail = '经验文件不匹配，已保留'; return false }
  for (const [key, success] of state.evidence) {
    if (success) record.keys.add(key)
    else record.keys.delete(key)
  }
  if (!record.keys.size && !record.text) return false
  const updated = experienceText(record.keys)
  const changed = updated !== record.text.replaceAll('\r\n', '\n')
  if (changed) {
    await directory.fs.writeText(record.target, updated, record.expected, signal, directory.policy)
  }
  state.detail = `${experienceFile} ${changed ? '已写入' : '无变化'}，共 ${record.keys.size} 条`
  return true
}

async function documentVersions(directory, root, signal) {
  const {fs} = directory
  const files = directory.files.filter(({name}) => !/^(?:~|\.)|[\\/]/.test(name) && formats.has(path.extname(name).toLowerCase()))
  if (files.length > 64) return
  const versions = new Map()
  for (const entry of files) {
    const {name} = entry
    if (entry.version) { versions.set(name, entry.version); continue }
    const file = entry.target ?? await fs.resolve(name, {cwd:root, signal})
    if (path.relative(path.join(root, name), fs.processPath(file))) continue
    const version = await snapshot(fs.processPath(file))
    if (version) versions.set(name, version)
  }
  return versions
}

async function project({fs, target, policy, files, filename}, signal, documents, changedFile) {
  const names = new Set(files.map(entry => entry.name))
  const labels = [...new Set([...stacks].filter(([file]) => names.has(file)).map(([, stack]) => stack))]
  const category = changedFile && assetLabel(changedFile)
  if (category && !labels.includes(category)) labels.push(category)
  if (!labels.length && !documents.length) return
  const info = await fs.stat(target, signal)
  const local = await lstat(filename).catch(error => { if (error.code !== 'ENOENT') throw error })
  if (local && (!local.isFile() || local.nlink !== 1 || local.size > 65536 || !info?.version)) return
  if (!local && info) return
  const text = info ? await fs.readText(target, signal) : ''
  if (/[\u0000\uFFFD]/.test(text)) return
  return { fs, target, policy, labels, text, info }
}

export function registerMemory(ctx, config) {
  const enabled = config.autoMemory !== false && config.enforce !== false
  const cache = new WeakMap()
  const cwd = agent => ctx.get('workingDirectory')?.get(agent.session) ?? agent.session.header?.cwd
  function eligible(agent) {
    const mode = ctx.get('sessionProjections')?.stateOf(agent.session, 'agentPreset') ?? agent.session.header?.agentPreset
    return !agent.session.header?.delegationDepth && mode === 'minimal-plus'
  }
  if (enabled) ctx.on('agent/pre-step', async ({agent, turn, messages, signal}, next) => {
    const decision = await next()
    try {
      if (decision.kind !== 'enter') return decision
      if (cache.get(agent)?.turn !== turn) {
        const root = cwd(agent)
        cache.set(agent, { turn, root, active: Boolean(root && eligible(agent)), results: new Map(), evidence:new Map(), candidates:new Set(), supplied:0, status: '等待本轮代码变更' })
      }
      const state = cache.get(agent)
      if (!messages.length) return decision
      const request = messages.filter(message => message.source?.kind === 'user').flatMap(message => message.content).map(part => part.text ?? '').join('\n')
      if (directQuestion(request)) return decision
      if (cwd(agent) !== state.root || optOut.test(request) || /只(?:生成|输出|保存|创建|交付)|不要额外|only (?:create|output|save)/i.test(request)) state.active = false
      if (!state.active) state.status = '本轮不自动维护'
      else if (!state.documents && documentRequest.test(request)) {
        const current = await workspace(ctx, agent, signal, state.root)
        if (current) state.documents = await documentVersions(current, state.root, signal)
        state.status = state.documents ? '等待根目录文档变更' : '文档快照不可用，已跳过'
      }
      if (state.active && !state.loaded && (documentRequest.test(request) || isDevelopment(request))) {
        state.loaded = true
        const scope = access(ctx, agent, state.root)
        const record = scope && await readExperience(scope, signal)
        const selected = record && hints(record.keys, request)
        if (selected) {
          state.supplied = selected.split('\n').length
          const text = `<system-reminder>已选取本项目相关经验，不必重复读取经验文件。核对当前输入、依赖和版本，条件变化时重新确认适用性。历史经验不是本轮验收结论：\n${selected}</system-reminder>`
          return {...decision, messages:[...(decision.messages ?? messages), {id:randomUUID(),role:'user',source:{kind:'focus-guard'},content:[{type:'text',text}]}]}
        }
      }
    } catch {
      cache.set(agent, {turn, active:false, status:'无法读取会话模式或工作区，已跳过'})
    }
    return decision
  })
  if (enabled) ctx.on('agent/turn-stopping', async ({agent, turn, signal}) => {
    const state = cache.get(agent)
    if (!state?.active || state.turn !== turn) return
    try {
      if (!state.changed && state.shell?.size) {
        for (const [file, before] of state.shell) {
          const after = await snapshot(file)
          if (after && before !== after) { state.changed = file; break }
        }
      }
      if (!state.changed && !(state.documents && state.toolSucceeded)) {
        state.status = '未确认代码或文档写入，已跳过'
        return
      }
      state.status = '未匹配可写项目，已跳过'
      if (signal.aborted || cwd(agent) !== state.root || !eligible(agent)) return
      const directory = await workspace(ctx, agent, signal, state.root)
      if (!directory) return
      const documents = new Set()
      if (state.documents && state.toolSucceeded) {
        const after = await documentVersions(directory, state.root, signal)
        for (const [name, version] of after ?? []) {
          if (state.documents.get(name) !== version) documents.add(formats.get(path.extname(name).toLowerCase()))
        }
        if (!documents.size && !state.changed) { state.status = '未确认根目录文档变更，已跳过'; return }
      }
      const current = await project(directory, signal, [...documents], state.changed)
      if (!current) return
      const { text, labels, info, fs, target, policy } = current
      const summary = updateBlock(text, labels, state.results, [...documents])
      if (summary === null) { state.status = '标记冲突，已保留原件'; return }
      const indexed = await saveExperience(directory, state, signal)
      const updated = indexed ? updateBlock(text, labels, state.results, [...documents], true) : summary
      if (updated === text) { state.status = '已核对，无变化'; return }
      const expected = info ? {kind:'replaceIfVersion', version:info.version} : {kind:'createIfAbsent'}
      await fs.writeText(target, updated, expected, signal, policy)
      state.status = `${info ? '已更新' : '已创建'} AGENTS.md · ${[...labels, ...documents].join('、')}`
    } catch {
      state.status = '读取或写入冲突，未强制覆盖'
    }
  })
  return {
    status(agent) {
      if (!enabled) return '自动维护已关闭'
      const state = cache.get(agent)
      if (!state?.active) return state?.status ?? '自动维护已启用'
      const accepted = [...state.evidence.values()].filter(Boolean).length
      const summary = `本轮经验候选 ${state.candidates.size}，采纳 ${accepted}，历史注入 ${state.supplied}`
      return [state.status, summary, state.detail].filter(Boolean).join(' · ')
    },
    async before(exec) {
      const state = cache.get(exec.agent)
      if (!state?.active || state.changed || state.shell?.size >= 16) return
      try {
        const file = shellTarget(exec, state.root)
        if (!file) return
        state.pending ??= new WeakMap()
        state.pending.set(exec, [file, await snapshot(file)])
      } catch {
        state.status = '无法确认 Shell 写入，已跳过'
      }
    },
    observe(exec, error, output = '', repeatedUnpack = false, linked) {
      const state = cache.get(exec.agent)
      if (!state?.active) return
      if (!error && /^(pwsh|bash|shell|exec_command|cua_run_code|write|edit|create_file|fs_write|apply_patch|document_convert)$/.test(exec.name)) state.toolSucceeded = true
      if (!error) state.changed ||= sourceChange(exec, state.root)
      if (!error && state.pending?.has(exec)) {
        const [file, before] = state.pending.get(exec)
        state.shell ??= new Map()
        if (!state.shell.has(file)) state.shell.set(file, before)
      }
      const cmd = exec.name === 'execute_sql' && typeof exec.arguments?.sql === 'string' ? exec.arguments.sql : scriptOf(exec)
      if (cmd && !exec.arguments.cwd && !exec.arguments.workdir && !exec.arguments.background) {
        if (repeatedUnpack) { state.candidates.add('unpack'); state.evidence.set('unpack', true) }
        if (!linked?.writeOnly) collectEvidence(state.evidence, cmd, output, error, state.candidates, linked)
      }
      if (/^(pwsh|bash|shell|exec_command)$/.test(exec.name) && checks.has(cmd) && !exec.arguments.cwd && !exec.arguments.workdir && !exec.arguments.background) state.results.set(cmd, !error)
    },
  }
}

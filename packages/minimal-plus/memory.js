import path from 'node:path'
import { lstat } from 'node:fs/promises'
import { risk } from './policy.js'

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
])
const code = /\.(?:java|kt|scala|groovy|gradle|[cm]?[jt]sx?|vue|svelte|py|go|rs|cs|c|cpp|h|sql|php|rb|swift|dart)$/i
const optOut = /只读|不(?:要|得|允许)?(?:改|写|创建|维护|更新).{0,16}(?:文件|记忆|agents?\.md)|只(?:能)?(?:修改|改动|编辑|写入)|禁止写|read.only|do not (?:write|edit|modify)|only (?:edit|modify)/i

export function updateBlock(text, labels, results) {
  const start = text.indexOf(begin)
  const finish = text.indexOf(end)
  if ((start < 0) !== (finish < 0) || start !== text.lastIndexOf(begin) || finish !== text.lastIndexOf(end) || finish < start) return null
  if (start >= 0 && (!/^<!-- delivery-guard:begin -->\r?$/m.test(text) || !/^<!-- delivery-guard:end -->\r?$/m.test(text))) return null
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const prior = start < 0 ? '' : text.slice(start, finish)
  const commands = [...checks].filter(([cmd, stack]) => labels.includes(stack) &&
    (results.get(cmd) ?? prior.split(/\r?\n/).includes(`- \`${cmd}\``))).map(([cmd]) => `- \`${cmd}\``)
  const block = [begin, '## 项目记忆（交付守卫自动维护）', `项目标识：${labels.join('、')}`,
    ...commands.length ? ['历史执行成功的命令（非当前版本验收结论）：', ...commands] : [], end].join(newline)
  if (start >= 0) return text.slice(0, start) + block + text.slice(finish + end.length)
  return text + (text ? newline.repeat(2) : '') + block + newline
}

function projectFile(file, root) {
  if (typeof file !== 'string') return false
  const relative = path.relative(root, path.resolve(root, file))
  return !path.isAbsolute(relative) && !/^(?:\.\.|\.git|node_modules|target|dist|build|output)(?:[\\/]|$)/i.test(relative) && (code.test(relative) || stacks.has(relative))
}

function sourceChange(exec, root) {
  const args = exec.arguments ?? {}
  let files = []
  if (exec.name === 'apply_patch') files = [...String(args.input ?? args.patch ?? '').matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map(match => match[1].trim())
  if (/^(write|edit|create_file|fs_write|str_replace)$/.test(exec.name)) files = [args.file_path ?? args.path ?? args.filePath]
  return files.some(file => projectFile(file, root))
}

function shellTarget(exec, root) {
  const args = exec.arguments ?? {}
  if (!/^(pwsh|bash|shell|exec_command)$/.test(exec.name) || args.cwd || args.workdir || args.background) return
  const command = args.command ?? args.cmd ?? ''
  const match = /(?:\b(?:Set-Content|Add-Content|Out-File)\s+(?:-(?:LiteralPath|FilePath|Path)\s+)?|>>?\s*)['"]?([\w.\\/-]+)(?=['"\s;|]|$)/i.exec(command)
  if (!match || !projectFile(match[1], root) || risk('write', {path:match[1]}, root)) return
  return path.resolve(root, match[1])
}

async function snapshot(file) {
  const info = await lstat(file, {bigint:true}).catch(error => { if (error.code !== 'ENOENT') throw error })
  if (info?.isFile()) return `${info.ino}:${info.mtimeNs}:${info.size}`
}

async function project(ctx, agent, signal, root) {
  const fs = ctx.get('fs')
  const policy = ctx.get('sandboxPolicy')?.resolve({ session: agent.session })
  if (!fs || !['workspace-write', 'danger-full-access'].includes(policy?.mode) || !root || !path.isAbsolute(root)) return
  if (policy.workspaceRoot && path.relative(policy.workspaceRoot, root)) return
  const target = await fs.resolve('AGENTS.md', { cwd: root, signal })
  const filename = path.join(root, 'AGENTS.md')
  if (path.relative(filename, fs.processPath(target))) return
  const entries = await fs.listDir(await fs.resolve(root, { cwd: root, signal }), signal)
  const names = new Set(entries.filter(entry => entry.type === 'file').map(entry => entry.name))
  const labels = [...new Set([...stacks].filter(([file]) => names.has(file)).map(([, stack]) => stack))]
  if (!labels.length) return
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
    const mode = ctx.get('agentPresets')?.presetForSession(agent.session) ?? agent.session.header?.agentPreset
    return !agent.session.header?.delegationDepth && mode === 'minimal-plus'
  }
  if (enabled) ctx.on('agent/pre-step', async ({agent, turn, messages}, next) => {
    const decision = await next()
    try {
      if (decision.kind !== 'enter') return decision
      if (cache.get(agent)?.turn !== turn) {
        const root = cwd(agent)
        cache.set(agent, { turn, root, active: Boolean(root && eligible(agent)), results: new Map(), status: '等待本轮代码变更' })
      }
      const state = cache.get(agent)
      if (messages.some(message => message.source?.kind === 'user' && message.content.some(part => optOut.test(part.text ?? '')))) state.active = false
      if (!state.active) state.status = '本轮不自动维护'
    } catch {
      cache.delete(agent)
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
          if (after && before !== after) { state.changed = true; break }
        }
      }
      if (!state.changed) return
      state.status = '未匹配可写项目，已跳过'
      if (signal.aborted || cwd(agent) !== state.root || !eligible(agent)) return
      const current = await project(ctx, agent, signal, state.root)
      if (!current) return
      const { text, labels, info, fs, target, policy } = current
      const updated = updateBlock(text, labels, state.results)
      if (updated === null) { state.status = '标记冲突，已保留原件'; return }
      if (updated === text) { state.status = '已核对，无变化'; return }
      const expected = info ? {kind:'replaceIfVersion', version:info.version} : {kind:'createIfAbsent'}
      await fs.writeText(target, updated, expected, signal, policy)
      state.status = `${info ? '已更新' : '已创建'} AGENTS.md · ${labels.join('、')}`
    } catch {
      state.status = '读取或写入冲突，未强制覆盖'
    }
  })
  return {
    status: agent => enabled ? cache.get(agent)?.status ?? '自动维护已启用' : '自动维护已关闭',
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
    observe(exec, error) {
      const state = cache.get(exec.agent)
      if (!state?.active) return
      if (!error && sourceChange(exec, state.root)) state.changed = true
      if (!error && state.pending?.has(exec)) {
        const [file, before] = state.pending.get(exec)
        state.shell ??= new Map()
        if (!state.shell.has(file)) state.shell.set(file, before)
      }
      const cmd = exec.arguments?.command ?? exec.arguments?.cmd
      if (/^(pwsh|bash|shell|exec_command)$/.test(exec.name) && checks.has(cmd) && !exec.arguments.cwd && !exec.arguments.workdir && !exec.arguments.background) state.results.set(cmd, !error)
    },
  }
}

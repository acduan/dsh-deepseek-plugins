/**
 * Host half of the DSH-native `/init` command.
 *
 * Codex's interactive `/init` is not reused: this command scans the session
 * workspace through `ctx.fs` and writes an AGENTS.md skeleton written for DSH
 * usage (preset, skills, permission presets and the focus-guard hard layer).
 *
 * The generated file is a skeleton, not a decision: forbidden paths and
 * completion criteria still need human review, and critical forbidden paths
 * must also be added to focus-guard's `protectedPaths`.
 */
import path from 'node:path'

export const name = 'command-init'

const MAX_ENTRIES = 300
const MAX_FILE_BYTES = 64 * 1024
const USAGE = 'Usage: /init [目录] [--force]'

function workspaceOf(ctx, agent) {
  const workingDirectory = ctx.get?.('workingDirectory')
  if (workingDirectory && agent) {
    try {
      const dir = workingDirectory.get(agent.session ?? { id: agent.id })
      if (typeof dir === 'string' && dir.length > 0) return path.resolve(dir)
    } catch {
      // Fall through to the session header or the process directory.
    }
  }
  const cwd = agent?.session?.header?.cwd
  return path.resolve(typeof cwd === 'string' && cwd.length > 0 ? cwd : process.cwd())
}

async function readBounded(fs, target, signal) {
  try {
    const bytes = await fs.readBytes(target, signal, MAX_FILE_BYTES)
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

function parseInput(rawInput) {
  const tokens = String(rawInput ?? '').trim().split(/\s+/u).filter(Boolean)
  let force = false
  const paths = []
  for (const token of tokens) {
    if (token === '--force') force = true
    else if (token.startsWith('--')) return { invalid: true }
    else paths.push(token.replace(/^"|"$/g, ''))
  }
  if (paths.length > 1) return { invalid: true }
  return { force, dir: paths[0] }
}

function detectStack(names, pkg) {
  const stacks = []
  if (names.includes('package.json')) stacks.push(pkg?.name ? `Node.js（${pkg.name}）` : 'Node.js')
  if (names.includes('pnpm-workspace.yaml') || names.includes('pnpm-lock.yaml')) stacks.push('pnpm 工作区')
  if (names.some((n) => /\.csproj$|\.sln$/iu.test(n))) stacks.push('.NET')
  if (names.includes('pom.xml') || names.includes('build.gradle') || names.includes('build.gradle.kts')) stacks.push('Java/JVM')
  if (names.includes('go.mod')) stacks.push('Go')
  if (names.includes('Cargo.toml')) stacks.push('Rust')
  if (names.includes('pyproject.toml') || names.includes('requirements.txt')) stacks.push('Python')
  return stacks.length > 0 ? stacks.join(' + ') : '待补充'
}

function firstSentence(readme) {
  if (!readme) return undefined
  const line = readme.split(/\r?\n/u).map((s) => s.trim()).find((s) => s.length > 0 && !/^[#!\-*]/u.test(s))
  if (!line) return undefined
  return line.length > 220 ? `${line.slice(0, 220)}…` : line
}

function commandLines(names, pkg) {
  const scripts = pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
  const runner = names.includes('pnpm-lock.yaml') || names.includes('pnpm-workspace.yaml') ? 'pnpm' : 'npm'
  const lines = []
  for (const key of ['test', 'build', 'lint', 'typecheck', 'dev', 'start']) {
    if (typeof scripts[key] === 'string') lines.push(`- ${key}：\`${runner} ${key}\``)
  }
  if (lines.length === 0) {
    if (names.includes('go.mod')) lines.push('- 验证命令：`go test ./...`')
    else if (names.includes('Cargo.toml')) lines.push('- 验证命令：`cargo test`')
    else if (names.includes('pyproject.toml') || names.includes('requirements.txt')) lines.push('- 验证命令：`pytest -q`')
    else if (names.includes('pom.xml')) lines.push('- 验证命令：`mvn test`')
    else lines.push('- 验证命令：无自动化测试，验收方式待补充')
  }
  return lines
}

/** Build the AGENTS.md skeleton from bounded observations. */
export function renderAgentsMd({ projectName, workspace, stack, summary, commands, directories }) {
  const lines = [
    `# ${projectName} 项目说明`,
    '',
    `${summary ?? `本项目技术栈：${stack}。`}`,
    '',
    '## DSH 使用约定',
    `- 本会话工作区：\`${workspace}\``,
    '- 推荐预设：极简+ · 执行效率守卫（系统执行规则 + 项目 AGENTS.md 自动加载 + 工具层硬守卫）',
    '- 技能按需加载：输入 `/技能名` 或让模型调用 `skill` 工具，完整内容只在调用时进入上下文',
    '- 常用命令：`/init` 重新生成骨架、`/compact` 压缩会话、`/goal` 设定目标',
    '- 权限默认 workspace-write；越界写入会被 focus-guard 拦截，确需放开时改该插件的 allowPaths',
    '- 关键禁区必须同时写入 focus-guard 的 protectedPaths——提示词不能替代硬兜底',
    '',
    '## 常用命令',
    `- 安装依赖：${stack.includes('pnpm') ? '`pnpm install`' : stack.includes('Node.js') ? '`npm install`' : '待补充'}`,
    ...commands,
    '',
    '## 目录与职责',
    ...directories.map((name) => `- \`${name}/\` — 用途待补充`),
    ...(directories.length === 0 ? ['- 待补充'] : []),
    '',
    '## 禁区（每条附一句原因）',
    '- 不改 `.env*`——含密钥，改了影响运行环境',
    '- 不改 `.git/`——版本历史，改动不可回溯',
    '- 不改 `node_modules/`、`dist/`、`build/`——由依赖安装或构建产生，手改会被覆盖',
    '- 不改 `~/.dsh/profiles/` 与应用安装目录——属于运行环境，不是项目代码',
    '',
    '## 完成标准',
    '- 上方「验证命令」跑通，无新增报错',
    '- 说明改动内容、验证结果与尚未完成的部分',
    '',
    '## 维护约定',
    '- 同一错误犯两次 → 补一条能挡住它的规则；定期删过时条目',
    '- 本文件随代码提交进版本库；临时覆盖用 AGENTS.override.md，不改本文件',
    '',
    '---',
    '',
    '由 DSH `/init` 生成骨架；请人工审核并补齐所有「待补充」项。',
    '',
  ]
  return lines.join('\n')
}

async function generate(ctx, invocation) {
  const fs = ctx.get?.('fs')
  if (!fs) return { kind: 'error', text: '文件系统服务不可用，无法生成 AGENTS.md。' }

  const parsed = parseInput(invocation.rawInput)
  if (parsed.invalid) return { kind: 'error', text: USAGE }

  const workspace = workspaceOf(ctx, invocation.agent)
  const targetDir = parsed.dir ? path.resolve(workspace, parsed.dir) : workspace

  // Keep the write inside the session workspace unless explicitly configured otherwise.
  const rel = path.relative(workspace, targetDir)
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    return { kind: 'error', text: '拒绝在工作区外生成 AGENTS.md。' }
  }

  const dirTarget = await fs.resolve(targetDir, { cwd: workspace, signal: invocation.signal })
  const info = await fs.stat(dirTarget, invocation.signal)
  if (!info || info.type !== 'directory') {
    return { kind: 'error', text: `目录不存在或不是目录：${targetDir}` }
  }

  const agentsTarget = await fs.resolve('AGENTS.md', { cwd: targetDir, signal: invocation.signal })
  const existing = await fs.stat(agentsTarget, invocation.signal)
  if (existing && existing.type === 'file' && !parsed.force) {
    return { kind: 'error', text: 'AGENTS.md 已存在；确认要覆盖时执行 `/init --force`。' }
  }

  const entries = await fs.listDir(dirTarget, invocation.signal)
  const names = entries.slice(0, MAX_ENTRIES).map((entry) => entry.name)
  const directories = entries
    .filter((entry) => entry.type === 'directory' && !entry.name.startsWith('.') && entry.name !== 'node_modules')
    .slice(0, 12)
    .map((entry) => entry.name)

  let pkg
  if (names.includes('package.json')) {
    const byName = new Map(entries.map((entry) => [entry.name, entry.target]))
    const text = await readBounded(fs, byName.get('package.json'), invocation.signal)
    if (text) {
      try {
        pkg = JSON.parse(text)
      } catch {
        pkg = undefined
      }
    }
  }
  let readme
  if (names.includes('README.md')) {
    const byName = new Map(entries.map((entry) => [entry.name, entry.target]))
    readme = await readBounded(fs, byName.get('README.md'), invocation.signal)
  }

  const stack = detectStack(names, pkg)
  const content = renderAgentsMd({
    projectName: pkg?.name ?? path.basename(targetDir),
    workspace: targetDir,
    stack,
    summary: firstSentence(readme),
    commands: commandLines(names, pkg),
    directories,
  })

  invocation.signal.throwIfAborted()
  const expected = existing && existing.type === 'file' ? undefined : { kind: 'createIfAbsent' }
  const policy = ctx.get('sandboxPolicy')?.resolve({ session: invocation.agent.session })
  try {
    await fs.writeText(agentsTarget, content, expected, invocation.signal, policy)
  } catch (error) {
    if (error.code !== 'FS_SANDBOX_DENIED') throw error
    const text = policy?.mode === 'read-only'
      ? '当前会话为只读，无法初始化。请切换到工作区可写后重新发送 `/init`。'
      : `当前会话不允许写入 ${targetDir}。请确认已选择正确的可写项目目录。`
    return { kind: 'error', text }
  }
  return {
    kind: 'success',
    text: `已生成 ${path.join(targetDir, 'AGENTS.md')}（技术栈：${stack}）。请人工审核「待补充」项与禁区，并把关键禁区同步到 focus-guard 的 protectedPaths。`,
  }
}

/** Register `/init` for agents that activate this preset. */
export function apply(ctx) {
  ctx.inject(['commands'], (scope) => {
    scope.effect(
      () => scope.commands.register({
        name: 'init',
        description: '直接发送即可在当前项目生成 AGENTS.md，默认不覆盖已有文件',
        input: { hint: '[目录] [--force]' },
        handler: (invocation) => generate(ctx, invocation),
      }),
      'minimal-plus: /init',
    )
  })
}

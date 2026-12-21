import { createHash, randomUUID } from 'node:crypto'
import { protocol, guidance } from './protocol.js'
import { feedback, risk } from './policy.js'
import { registerMemory } from './memory.js'

export const name = 'focus-guard'
export const inject = ['systemPrompt', 'tools']

function workdir(ctx, exec) {
  const session = exec.agent?.session
  return ctx.get?.('workingDirectory')?.get(session ?? {id:exec.agent.id}) || session?.header?.cwd || exec.host?.cwd || process.cwd()
}

function verification(exec, patterns) {
  if (/^document_(render|convert)$/.test(exec.name)) return 'office'
  if (!/^(pwsh|bash|shell|exec_command)$/.test(exec.name)) return
  const command = exec.arguments?.command ?? exec.arguments?.cmd ?? ''
  if (!patterns.some(pattern => pattern.test(command))) return
  return createHash('sha256').update(JSON.stringify([exec.name, command, exec.arguments.cwd, exec.arguments.workdir])).digest('hex')
}

export function apply(ctx, config = {}) {
  const enforce = !config.logOnly && config.enforce !== false
  const patterns = config.verifyPatterns?.map(pattern => new RegExp(pattern, 'i')) ?? [
    /\b(?:mvnw?|gradlew?|npm|pnpm|yarn|bun|dotnet|cargo|go|make)\b[^\n;|]*\b(?:build|test|package|verify|check|lint|typecheck)\b/i,
    /\b(?:pytest|jest|vitest|mocha|tox|nox|tsc|node --test|build\.cmd)\b/i,
  ]
  const limit = Number.isSafeInteger(config.failureLimit) && config.failureLimit > 0 ? config.failureLimit : 2
  const agents = new WeakMap()
  const pending = new WeakMap()
  const usage = new WeakMap()
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'assistant/message' || !event.data?.usage) return
    const counts = usage.get(session) ?? { steps: 0, output: 0 }
    counts.steps++
    counts.output += event.data.usage.outputTokens ?? 0
    usage.set(session, counts)
  })
  function state(agent) {
    if (!agents.has(agent)) agents.set(agent, { failures: new Map(), hits: 0, calls: 0, errors: 0 })
    return agents.get(agent)
  }
  ctx.systemPrompt.section({ name: 'focus-guard:protocol', order: 155, text: protocol })
  ctx.on('agent/pre-step', async ({messages}, next) => {
    const decision = await next()
    if (decision.kind !== 'enter') return decision
    const request = messages.filter(message => message.source?.kind === 'user').flatMap(message => message.content).map(part => part.text ?? '').join('\n')
    const text = guidance(request)
    if (!text) return decision
    const reminder = {id:randomUUID(),role:'user',source:{kind:'focus-guard'},content:[{type:'text',text:`<system-reminder>\n${text}\n</system-reminder>`}]}
    return {...decision, messages:[...decision.messages, reminder]}
  })
  const memory = registerMemory(ctx, {...config, enforce})

  ctx.on('tools/pre-execute', async (exec, next) => {
    const stats = state(exec.agent)
    let root = config.workspace
    try { root ??= workdir(ctx, exec) } catch { root = exec.host?.cwd }
    const key = verification(exec, patterns)
    const failed = stats.failures.get(key)
    let reason = risk(exec.name, exec.arguments ?? {}, root, config)
    if (failed && failed.count >= limit && Date.now() - failed.time < 120_000) {
      reason ??= key === 'office' ? 'office' : 'repeat'
    }
    if (reason) {
      stats.hits++
      stats.last = reason
      if (enforce) return { kind: 'deny', reason: `交付守卫：${feedback[reason]}` }
      ctx.logger?.info(`[focus-guard] WOULD DENY: ${reason}`)
    }
    return next()
  })

  ctx.on('tools/execute', async (exec, next) => {
    pending.set(exec, verification(exec, patterns))
    await memory.before(exec)
    return next()
  })
  ctx.on('tools/result', (exec, result) => {
    if (!pending.has(exec)) return
    const key = pending.get(exec)
    pending.delete(exec)
    const stats = state(exec.agent)
    stats.calls++
    const text = result.content?.filter(part => part.type === 'text').map(part => part.text).join('\n') ?? ''
    const error = result.isError || /\[exit code: -?[1-9]\d*\]\s*$/.test(text) || Boolean(key && /^(?:Traceback \(most recent call last\):|\[INFO\] BUILD FAILURE\s*$|ModuleNotFoundError:|Error: sandbox-local:)/m.test(text))
    if (error) stats.errors++
    memory.observe(exec, error)
    if (!error && /^(write|edit|apply_patch|create_file|fs_write)$/.test(exec.name)) {
      for (const id of stats.failures.keys()) if (id !== 'office') stats.failures.delete(id)
    }
    if (!key) return
    if (!error) {
      stats.failures.delete(key)
      return
    }
    if (key === 'office' && !/LibreOffice conversion failed|EPIPE|broken pipe|renderer unavailable/i.test(text)) return
    const previous = stats.failures.get(key)
    const time = Date.now()
    const count = previous && time - previous.time < 120_000 ? previous.count + 1 : 1
    stats.failures.set(key, { count, time })
    if (stats.failures.size > 64) stats.failures.delete(stats.failures.keys().next().value)
  })

  ctx.inject(['commands'], scope => {
    scope.effect(() => scope.commands.register({
      name: 'delivery-status',
      description: '查看交付守卫状态与当前 Agent 的工具统计',
      handler: ({ agent }) => {
        const stats = state(agent)
        const last = stats.last ? ` 最近：${feedback[stats.last]}` : ''
        const counts = usage.get(agent.session)
        const tokens = counts ? `模型响应 ${counts.steps} 次，输出 ${counts.output} Token。` : ''
        return { kind: 'success', text: `极简+ · ${enforce ? '拦截' : '观察'}｜工具 ${stats.calls}，错误 ${stats.errors}，规则命中 ${stats.hits}。${tokens}${last}\n项目记忆：${memory.status(agent)}` }
      },
    }), 'delivery-guard:status')
  })
}

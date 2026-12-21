import { createHash, randomUUID } from 'node:crypto'
import { protocol, guidance, documentRequest } from './protocol.js'
import { feedback, risk } from './policy.js'
import { registerMemory } from './memory.js'
import { archiveAllowed, executionFailed, scriptOf } from './execution.js'
import { documentStep, phaseReport, trackExecution } from './workflow.js'

export const name = 'focus-guard'
export const inject = ['systemPrompt', 'tools']

function workdir(ctx, exec) {
  const session = exec.agent?.session
  return ctx.get?.('workingDirectory')?.get(session ?? {id:exec.agent.id}) || session?.header?.cwd || exec.host?.cwd || process.cwd()
}

function verification(exec, patterns) {
  if (/^document_(render|convert)$/.test(exec.name)) return 'office'
  const command = scriptOf(exec)
  if (!command) return
  if (!patterns.some(pattern => pattern.test(command))) return
  return createHash('sha256').update(JSON.stringify([exec.name, command, exec.arguments.cwd, exec.arguments.workdir])).digest('hex')
}

function repeatedTrace(review, text) {
  const tail = text.slice(-8192)
  const frame = [...tail.matchAll(/^\s*File "([^"\r\n]+)", line (\d+), in ([^\r\n]+)/gm)].at(-1)
  const error = /^(\w+Error): ([^\r\n]+)/m.exec(tail)
  if (!frame || !error) return false
  const signature = createHash('sha256').update(frame[0].trim() + '\n' + error[0]).digest('hex')
  const count = (review.traces.get(signature) ?? 0) + 1
  review.traces.set(signature, count)
  if (review.traces.size > 16) review.traces.delete(review.traces.keys().next().value)
  if (count !== 2) return false
  review.repeated = true
  return error[0].startsWith('ValueError: too many values to unpack')
}

export function apply(ctx, config = {}) {
  const enforce = !config.logOnly && config.enforce !== false
  const patterns = config.verifyPatterns?.map(pattern => new RegExp(pattern, 'i')) ?? [
    /\b(?:mvnw?|gradlew?|npm|pnpm|yarn|bun|dotnet|cargo|go|make)\b[^\n;|]*\b(?:build|test|package|verify|check|lint|typecheck)\b/i,
    /\b(?:pytest|jest|vitest|mocha|tox|nox|tsc|node --test|playwright test|build\.cmd)\b/i,
  ]
  const limit = Number.isSafeInteger(config.failureLimit) && config.failureLimit > 0 ? config.failureLimit : 2
  const agents = new WeakMap()
  const pending = new WeakMap()
  const checked = new WeakMap()
  const usage = new WeakMap()
  const reviews = new WeakMap()
  const timing = new WeakMap()
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/start') timing.set(session, {start:event.time ?? Date.now()})
    if (timing.has(session)) timing.get(session).last = event.time ?? Date.now()
    if (event.type === 'turn/end' && timing.has(session)) timing.get(session).end = event.time ?? Date.now()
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
  ctx.on('agent/pre-step', async ({messages, agent, turn}, next) => {
    const decision = await next()
    if (decision.kind !== 'enter') return decision
    const request = messages.filter(message => message.source?.kind === 'user').flatMap(message => message.content).map(part => part.text ?? '').join('\n')
    if (!agent) return decision
    if (!reviews.has(agent) || reviews.get(agent).turn !== turn) reviews.set(agent, {turn, renders:0, traces:new Map(), archives:[], longScripts:0, validations:0})
    const review = reviews.get(agent)
    if (/精细调整|逐页优化|精调|反复调整|多轮排版|逐页调整/.test(request)) review.fineTune = true
    if (documentRequest.test(request)) review.document = true
    if (/@|引用|会话/.test(request)) review.reference = true
    if (/压缩包|解压|归档文件|\bzip\b|\barchive\b/i.test(request)) {
      if (/(?:不|勿|禁止|无需|别|do not|don't).{0,20}(?:压缩包|解压|归档文件|zip|archive)/i.test(request)) review.archives = []
      else review.archives.push(request.replaceAll('\\', '/'))
    }
    let text = request ? guidance(request) : ''
    if (enforce && review.repeatWrite && !review.writeWarned && !request) {
      review.writeWarned = true
      text = '同一目标用相同方式写入已失败两次。先检查路径、编码及写入结果，修正原因后只重试必要部分，避免重复传输整个脚本。'
    } else if (enforce && review.longFailure && !review.longWarned && !request) {
      review.longWarned = true
      text = '长脚本执行失败。先检查目标路径、文件大小和首个错误；已写入则局部修补，未写入则分段写入并核对，避免整段重发。'
    } else if (enforce && review.repeated && !review.warned && !request) {
      review.warned = true
      text = '相同位置和异常已出现两次。先核对最后一帧的输入与预期结构，确认修复实际生效后再运行，不要原样重试。'
    } else if (enforce && review.repeatCheck && !review.checkWarned && !request) {
      review.checkWarned = true
      text = '相同验证已重复成功，未检测到中间改动。除非需要稳定性检查、环境有变化或用户要求复测，否则复用此结果，转向尚未覆盖的验收项。'
    } else if (enforce && !review.fineTune && review.renders >= 3 && !review.reminded && !request) {
      review.reminded = true
      review.closing = {start:timing.get(agent.session)?.last ?? Date.now(), calls:state(agent).calls, output:usage.get(agent.session)?.output ?? 0}
      text = '已多次生成预览。复用已有验证结果，只补缺失的验收证据。无实质缺陷即交付，不再重复回读、计算无要求的哈希或重排。'
    } else if (enforce && !review.fineTune && review.rounds >= 2 && !review.escalated && !request) {
      review.escalated = true
      text = '同一文档已反复保存并调用预览。请停止非必要的微调，只修正遮挡、截断或明确未满足的要求。核对最终版本尚缺的正文与版式证据后交付，预览不代表正文一致。'
    }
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
    const review = reviews.get(exec.agent)
    if (review?.document && review.reference && !archiveAllowed(review.archives, scriptOf(exec), root)) reason ??= 'archive'
    if (failed && failed.count >= limit && Date.now() - failed.time < 120_000) {
      reason ??= key === 'office' ? 'office' : 'repeat'
    }
    if (reason) {
      stats.hits++
      stats.last = reason
      if (enforce) return { kind: 'deny', reason: `交付守卫：${feedback[reason]}` }
      ctx.logger?.info(`[focus-guard] WOULD DENY: ${reason}`)
    }
    checked.set(exec, {key, args:exec.arguments, command:scriptOf(exec)})
    return next()
  })

  ctx.on('tools/execute', async (exec, next) => {
    const check = checked.get(exec)
    checked.delete(exec)
    pending.set(exec, check && check.args === exec.arguments && check.command === scriptOf(exec) ? check.key : verification(exec, patterns))
    await memory.before(exec)
    return next()
  })
  ctx.on('tools/result', (exec, result) => {
    if (!pending.has(exec)) return
    const key = pending.get(exec)
    pending.delete(exec)
    const stats = state(exec.agent)
    stats.calls++
    const parts = result.content ?? []
    const text = parts.length === 1 && parts[0].type === 'text' ? parts[0].text ?? '' : parts.filter(part => part.type === 'text').map(part => part.text).join('\n')
    const script = scriptOf(exec)
    const error = executionFailed(result, text, script || key || exec.name === 'execute_sql')
    if (error) stats.errors++
    const review = reviews.get(exec.agent)
    if (review) trackExecution(review, exec, script, text, error, key, timing.get(exec.agent.session)?.last ?? Date.now())
    if (review && script.length >= 8192) {
      review.longScripts++
      if (error) review.longFailure = true
    }
    const linked = review?.document ? documentStep(review, exec, script, text, error) : undefined
    const repeatedUnpack = error && review && repeatedTrace(review, text)
    memory.observe(exec, error, text, repeatedUnpack, linked)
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
        const review = reviews.get(agent)
        const clock = timing.get(agent.session)
        const elapsed = clock ? `${Math.max(0, Math.round(((clock.end ?? Date.now()) - clock.start) / 1000))} 秒，` : ''
        const progress = review ? `本轮${elapsed}开发验证 ${review.validations} 次，变更后成功命令 ${review.checks?.size ?? 0} 种，正文核对 ${review.contentChecks ?? 0} 次，预览调用 ${review.renders} 次，长脚本 ${review.longScripts} 次，重复异常 ${review.repeated || review.repeatWrite ? '有' : '无'}。${phaseReport(review,clock)}` : ''
        const closing = review?.closing
        const stage = review?.stage ? `\n文档：${review.stage}。` : ''
        const tail = closing ? `收尾提醒后：${Math.max(0,Math.round(((clock?.end ?? Date.now()) - closing.start)/1000))} 秒，工具 ${stats.calls - closing.calls} 次，输出 ${(counts?.output ?? 0) - closing.output} Token。` : ''
        return { kind: 'success', text: `极简+ · ${enforce ? '拦截' : '观察'}｜工具 ${stats.calls}，错误 ${stats.errors}，规则命中 ${stats.hits}。${tokens}${last}${progress}${stage}${tail}\n项目记忆：${memory.status(agent)}` }
      },
    }), 'delivery-guard:status')
  })
}

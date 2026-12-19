/**
 * Host half of `@local/dsh-minimal-plus`: the 专注守卫 (focus guard).
 *
 * DSH 0.3.0-rc.4 contract (verified through cordis_inspect Event/Event):
 *   'tools/pre-execute'(exec: ToolExecution, next: () => Promise<PreToolDecision>)
 *       => Promise<PreToolDecision>
 *   PreToolDecision = { kind: 'allow' }
 *                   | { kind: 'deny', reason: string }
 *                   | { kind: 'cancel' }
 *                   | { kind: 'ask', reason?, displayReason? }
 *
 * `exec` carries `name` (tool name), `arguments` (parsed args), `agent`, `host`
 * and `signal`. There is no `payload.deny()` in this version: a denial is the
 * returned decision object, and allowing means calling `next()`.
 *
 * Two guards, both fail-open on internal errors so a guard bug never stalls a task:
 *   1. change scope - a write tool target, or a path in a write-intent shell
 *      command, must stay inside the session workspace or `allowPaths`, and may
 *      never touch `protectedPaths`.
 *   2. verification budget - test/build/lint commands are counted per session;
 *      beyond `maxVerifyRuns` the call is denied with "deliver now" guidance.
 */
import path from 'node:path'

export const name = 'focus-guard'

const DEFAULT_VERIFY_PATTERNS = [
  '\\b(npm|pnpm|yarn|bun)\\s+(run\\s+)?(test|build|lint|typecheck)\\b',
  '\\b(pytest|jest|vitest|mocha|tox|nox|tsc)\\b',
  '\\bnode\\s+--test\\b',
  '\\b(dotnet|gradle|mvn)\\b.*\\b(test|build)\\b',
  '\\bgo\\s+(test|vet|build)\\b',
  '\\bcargo\\s+(test|build|clippy)\\b',
  '\\bmake\\s+(test|check)\\b',
]

const WRITE_TOOL = /\b(?:write|edit|apply_patch|str_replace|create_file|fs_write|notebook_edit)\b/i
const SHELL_TOOL = /^(?:pwsh|bash|sh|shell|terminal|exec|run_code)$/i
const PATH_KEYS = ['file_path', 'filePath', 'path', 'target_file', 'filename', 'file', 'target']

const SHELL_WRITE_INTENT = [
  /\b(?:Set-Content|Add-Content|Out-File|Clear-Content|Set-Item|New-Item|New-ItemProperty|Set-ItemProperty|Copy-Item|Move-Item|Rename-Item|Remove-Item|Remove-ItemProperty)\b/i,
  /\b(?:mkdir|md|rmdir|rd|del|erase|ren|move|copy|tee|touch|truncate|chmod|chown|dd)\b/i,
  /\bgit\s+(?:apply|checkout|reset|clean|stash|commit|merge|rebase|push|pull|init|clone)\b/i,
  /(?:^|[^\w])(?:>>|>)\s*(?:"[^"]+"|'[^']+'|[^\s;&|]+)/,
]

const PATH_TOKEN = /[A-Za-z]:[\\/][^\s"'`;|&<>]+|\\\\[^\s"'`;|&<>]+|(?:\.{1,2}[\\/]|[\\/])[^\s"'`;|&<>]+/g

function asList(value, fallback = []) {
  if (Array.isArray(value)) return value
  return value === undefined || value === null ? fallback : [value]
}

function withinRoot(target, root) {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function argsOf(exec) {
  const args = exec?.arguments
  return args && typeof args === 'object' && !Array.isArray(args) ? args : {}
}

function pickPath(args) {
  for (const key of PATH_KEYS) {
    const value = args[key]
    if (typeof value === 'string' && value.length > 0) return value
    if (Array.isArray(value)) {
      const first = value.find((item) => typeof item === 'string' && item.length > 0)
      if (first) return first
    }
  }
  return undefined
}

function commandOf(exec) {
  const command = argsOf(exec).command
  return typeof command === 'string' ? command : ''
}

/**
 * Register the two guards on the preset's scoped context.
 * @param {object} ctx - Cordis plugin context.
 * @param {object} config - Row config from cordis.patch.yml.
 */
export function apply(ctx, config = {}) {
  const configuredWorkspace = config.workspace ? path.resolve(config.workspace) : undefined
  const allowPathInputs = asList(config.allowPaths)
  const protectedPathInputs = asList(config.protectedPaths, ['.git', '.env'])
  const configuredBudget = Number(config.maxVerifyRuns)
  const maxVerifyRuns = Number.isFinite(configuredBudget) ? configuredBudget : 2
  const logOnly = config.logOnly === true
  const guardShellWrites = config.guardShellWrites !== false

  const log = (...parts) => console.log('[focus-guard]', ...parts)
  const verifyPatterns = asList(config.verifyPatterns, DEFAULT_VERIFY_PATTERNS)
    .map((source) => {
      try {
        return new RegExp(String(source), 'i')
      } catch (error) {
        log('bad verify pattern ignored:', String(source), error?.message)
        return undefined
      }
    })
    .filter(Boolean)

  const verifyCounts = new Map()
  log(`active. workspace=${configuredWorkspace ?? 'session'} maxVerifyRuns=${maxVerifyRuns} logOnly=${logOnly} guardShellWrites=${guardShellWrites}`)

  /** Resolve the workspace root for one call: explicit config > session directory > tool host cwd. */
  function workspaceOf(exec) {
    if (configuredWorkspace) return configuredWorkspace
    const agent = exec?.agent
    const workingDirectory = ctx.get?.('workingDirectory')
    if (workingDirectory && agent) {
      try {
        const dir = workingDirectory.get(agent.session ?? { id: agent.id })
        if (typeof dir === 'string' && dir.length > 0) return path.resolve(dir)
      } catch {
        // Fall through to the tool host or the process directory.
      }
    }
    const hostCwd = exec?.host?.cwd
    if (typeof hostCwd === 'string' && hostCwd.length > 0) return path.resolve(hostCwd)
    return path.resolve(process.cwd())
  }

  /** Check one resolved target against protected paths and allowed roots. */
  function targetProblem(target, root, allowPaths, protectedPaths) {
    if (protectedPaths.some((p) => withinRoot(target, p))) {
      return `禁止修改受保护路径：${target}`
    }
    if (!withinRoot(target, root) && !allowPaths.some((p) => withinRoot(target, p))) {
      return `超出本次任务允许的改动范围：${target}。只允许工作区及 allowPaths 声明的路径，请回到任务范围内。`
    }
    return undefined
  }

  /** Return a deny decision, or undefined in observe-only mode. */
  function deny(reason) {
    log(logOnly ? 'WOULD DENY:' : 'DENY:', reason)
    if (logOnly) return undefined
    return { kind: 'deny', reason }
  }

  /** Decide on one pending call without touching `next()`. */
  function inspect(exec) {
    const tool = String(exec?.name ?? '')
    const sessionId = String(exec?.agent?.id ?? 'default')
    const root = workspaceOf(exec)
    const allowPaths = allowPathInputs.map((p) => path.resolve(root, p))
    const protectedPaths = protectedPathInputs.map((p) => path.resolve(root, p))

    if (WRITE_TOOL.test(tool)) {
      const raw = pickPath(argsOf(exec))
      if (!raw) return undefined
      const target = path.resolve(root, raw)
      const problem = targetProblem(target, root, allowPaths, protectedPaths)
      return problem ? deny(problem) : undefined
    }

    if (!SHELL_TOOL.test(tool)) return undefined
    const command = commandOf(exec)
    if (!command) return undefined

    if (verifyPatterns.some((re) => re.test(command))) {
      const used = verifyCounts.get(sessionId) || 0
      if (used >= maxVerifyRuns) {
        return deny(
          `验证额度已用完（${used}/${maxVerifyRuns}）。请停止重复测试，直接交付当前结果，并说明尚未验证的部分。`,
        )
      }
      verifyCounts.set(sessionId, used + 1)
      log(`verify ${used + 1}/${maxVerifyRuns}: ${command.slice(0, 120)}`)
    }

    if (!guardShellWrites || !SHELL_WRITE_INTENT.some((re) => re.test(command))) return undefined

    PATH_TOKEN.lastIndex = 0
    let match
    while ((match = PATH_TOKEN.exec(command)) !== null) {
      const raw = match[0].replace(/[),;]+$/, '')
      if (!raw) continue
      let target
      try {
        target = path.resolve(root, raw)
      } catch {
        continue
      }
      const problem = targetProblem(target, root, allowPaths, protectedPaths)
      if (problem) return deny(problem)
    }
    return undefined
  }

  ctx.on('tools/pre-execute', async (exec, next) => {
    try {
      const decision = inspect(exec)
      if (decision) return decision
      return next()
    } catch (error) {
      log('internal error (pass-through):', error?.message)
      return next()
    }
  })
}

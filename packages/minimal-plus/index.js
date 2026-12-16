/**
 * Host half of the `@local/dsh-minimal-plus` bundle.
 *
 * Registers the upstream Computer Use rules (`computer-use`) as an on-demand
 * skill in this preset's skill layer. The preset's `skill-filesystem` row
 * discovers the user's own skills (such as `/grill-me`); this file only adds
 * the rule set that ships inside the installed `@deepseek-ai/dsh-cua` package.
 * Nothing is loaded into the model context until the user invokes
 * `/computer-use` or the model calls the `skill` tool.
 *
 * The asset is read from the running DSH installation (anchored through the
 * Desktop-published `profileContext.installAnchor`) so the rules stay in sync
 * with the installed CUA provider. A missing or unreadable asset only logs a
 * warning: the rest of the preset still loads.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

export const name = 'minimal-plus-skills'
export const inject = ['skills']

const DESCRIPTION = 'Rules for acting on or reading the user’s apps (mail, calendar, chat, browser, file manager, system settings) and accounts, by cua, shell, scripts or app APIs, and for deleting or replacing files the user already had: not disturbing the user, when to ask, what only the user may do, what needs confirmation, privacy, checking and reporting. Load before the first such step, even a read-only one; not needed for work on a code project. Load again after your context has been summarized.'

/**
 * Resolve the Computer Use rule asset shipped with the installed CUA package.
 * @param {object} ctx - Plugin context with optional `profileContext`.
 * @returns {string} Absolute path to `assets/computer-use.md`.
 */
export function computerUseAssetPath(ctx) {
  const anchor = ctx.get?.('profileContext')?.installAnchor
    ?? (process.env.DSH_INSTALL_DIR ? join(process.env.DSH_INSTALL_DIR, 'package.json') : undefined)
  const requireFrom = createRequire(anchor ?? import.meta.url)
  const manifest = requireFrom.resolve('@deepseek-ai/dsh-cua/package.json')
  return join(dirname(manifest), 'assets', 'computer-use.md')
}

/**
 * Register the packaged Computer Use rules for this preset's scope.
 * @param {object} ctx - Cordis plugin context with `skills`.
 */
export function apply(ctx) {
  try {
    const content = readFileSync(computerUseAssetPath(ctx), 'utf8').trimEnd()
    ctx.skills.register({
      name: 'computer-use',
      description: DESCRIPTION,
      source: 'runtime',
      provider: 'dsh-cua',
      content,
    })
  } catch (error) {
    ctx.logger?.warn?.('minimal-plus: computer-use skill unavailable: %s', error)
  }
}

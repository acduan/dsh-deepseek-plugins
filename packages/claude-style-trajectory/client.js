/**
 * @local/dsh-claude-style-trajectory — Claude Code–style conversation trajectory for DSH.
 *
 * The plugin keeps the host's tool cards, file links, diff bodies, disclosure
 * behavior, and session logs intact, and enhances what the reader sees:
 *
 *   • process group headers become "Thinking 1m 15s" while the model is
 *     thinking and "Editing build_docx.js 2m 35s" while a file is being edited;
 *   • tool rows use Claude's short verbs ("Editing", "Edited", "Created",
 *     "Searching", "Ran skill") and keep the useful path/description summary;
 *   • a shell row with a human description hides the generic "Bash" title and
 *     shows only that description, with a red "Failed" suffix on failures;
 *   • shell descriptions are translated through the profile's built-in
 *     cotTranslation service when it is enabled;
 *   • diff totals keep their added/removed colors while the row is at rest;
 *   • the expanded reasoning body stays host-owned, so DSH's default Markdown
 *     typography (and the built-in reasoning translation) remain in effect.
 *
 * The enhancement is a shell overlay that annotates the host's existing rows
 * with `data-ccx-*` attributes and restores every changed attribute/text when
 * the plugin unloads. The plugin itself never changes session events or sends
 * model requests; shell description translation, when enabled, is delegated to
 * the profile's cotTranslation service.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-claude-style-trajectory',
  factory: function factory(require) {
    const React = require('react')
    const h = React.createElement
    const { memo, useEffect, useMemo, useRef, useSyncExternalStore } = React
    const NS = 'claudeStyleTrajectory'

    const zh = {
      'aria.runningShort': '思考中',
      'aria.running': '思考中，已用 {elapsed}',
      'aria.done': '已思考 {elapsed}，{action}',
      'aria.doneGeneric': '思考了一段时间，{action}',
      'aria.expand': '点击展开',
      'aria.collapse': '点击收起',
      'aria.groupRunning': '{label}，已用 {elapsed}，{action}',
      'aria.groupDone': '{label}，用时 {elapsed}，{action}',
      'aria.groupGeneric': '{label}，{action}',
    }
    const en = {
      'aria.runningShort': 'Thinking',
      'aria.running': 'Thinking, {elapsed} elapsed',
      'aria.done': 'Thought for {elapsed}; {action}',
      'aria.doneGeneric': 'Thought for a while; {action}',
      'aria.expand': 'activate to expand',
      'aria.collapse': 'activate to collapse',
      'aria.groupRunning': '{label}, {elapsed} elapsed; {action}',
      'aria.groupDone': '{label}, {elapsed}; {action}',
      'aria.groupGeneric': '{label}; {action}',
    }

    const EMPTY_SOURCE = {
      subscribe: () => () => {},
      getSnapshot: () => null,
    }
    const THOUGHT_SELECTOR = '[data-variant="think"]'
    const ROW_SELECTOR = '[data-disclosure-row]'
    const TOOL_SELECTOR = '[data-tool]'
    const GROUP_SELECTOR = '[data-chat-group-key][data-step-process]'
    const ORIGINAL_ARIA = new WeakMap()
    const ROW_STARTED_AT = new WeakMap()
    const GROUP_OBSERVED = new WeakMap()
    const TOOL_TITLE_ORIGINAL = new WeakMap()
    const ROW_VISIBILITY = new WeakMap()

    /** Short Claude-style verbs for active and settled tool rows. */
    const TOOL_VERBS = {
      grep: ['Searching', 'Searched'],
      glob: ['Searching', 'Searched'],
      read: ['Reading', 'Read'],
      read_image: ['Reading', 'Read'],
      web_fetch: ['Fetching', 'Fetched'],
      web_search: ['Searching the web', 'Searched the web'],
      write: ['Creating', 'Created'],
      edit: ['Editing', 'Edited'],
      apply_patch: ['Editing', 'Edited'],
      skill: ['Running skill', 'Ran skill'],
      present: ['Presenting', 'Presented'],
      run_code: ['Running code', 'Ran code'],
      cua_run_code: ['Running code', 'Ran code'],
      office_render: ['Rendering document', 'Rendered document'],
      office_convert: ['Converting document', 'Converted document'],
      office_recalculate: ['Recalculating workbook', 'Recalculated workbook'],
      subagent: ['Running agent', 'Ran agent'],
      subagent_fork: ['Running agent', 'Ran agent'],
      send_message: ['Messaging agent', 'Messaged agent'],
      todo_write: ['Updating plan', 'Updated plan'],
      create_goal: ['Creating goal', 'Created goal'],
      update_goal: ['Updating goal', 'Updated goal'],
      ask_user_question: ['Asking you', 'Asked you'],
    }

    /** Group titles use the gerund of the current activity, without noisy details. */
    const GROUP_VERBS = {
      thinking: 'Thinking',
      read: 'Reading',
      readImage: 'Reading',
      search: 'Searching',
      edit: 'Editing',
      write: 'Creating',
      commands: 'Running command',
      code: 'Running code',
      webSearch: 'Searching the web',
      webFetch: 'Fetching',
      subagents: 'Running agents',
      plan: 'Updating plan',
      questions: 'Waiting for your input',
      tools: 'Running tool',
      context: 'Reading context',
    }

    const GROUP_FILE_DETAIL = new Set(['read', 'readImage', 'edit', 'write'])

    /** Format whole seconds in the compact style used by Claude Code. */
    function formatElapsed(seconds) {
      const value = Math.max(0, Math.round(Number(seconds) || 0))
      if (value < 60) return value + 's'
      const minutes = Math.floor(value / 60)
      const rest = value % 60
      if (minutes < 60) return rest === 0 ? minutes + 'm' : minutes + 'm ' + rest + 's'
      const hours = Math.floor(minutes / 60)
      const restMinutes = minutes % 60
      return restMinutes === 0 ? hours + 'h' : hours + 'h ' + restMinutes + 'm'
    }

    /**
     * Return the visible Claude-style label and numeric parts for one row.
     * `elapsedMs === null` means the duration is unknown (historical row).
     */
    function thoughtInfo(state, elapsedMs) {
      const finite = typeof elapsedMs === 'number' && Number.isFinite(elapsedMs)
      if (state === 'running') {
        const seconds = finite ? Math.max(0, Math.floor(elapsedMs / 1000)) : 0
        return {
          kind: 'running',
          seconds,
          base: seconds >= 1 ? 'Thinking... ' + formatElapsed(seconds) : 'Thinking...',
        }
      }
      if (!finite) return { kind: 'done', seconds: null, base: 'Thought for a while' }
      const seconds = Math.max(1, Math.round(elapsedMs / 1000))
      return { kind: 'done', seconds, base: 'Thought for ' + formatElapsed(seconds) }
    }

    /**
     * Derive per-assistant-step start/end timestamps from the loaded Chat target.
     * The end is the assistant message time, so tool execution after the message
     * does not inflate the thought duration.
     */
    function computeThoughtTimings(snapshot) {
      const timings = new Map()
      if (snapshot === null || snapshot === undefined || typeof snapshot.nodes?.values !== 'function') return timings
      for (const node of snapshot.nodes.values()) {
        if (node === null || node === undefined || node.kind !== 'assistant-step') continue
        const location = node.location
        if (location?.kind !== 'step' || location.step?.start === undefined) continue
        const start = Number(location.step.start.time)
        if (!Number.isFinite(start)) continue
        const data = node.data
        const finalTime = Number(data?.finalNode?.time)
        const dataTime = Number(data?.time)
        let end = null
        if (Number.isFinite(finalTime)) end = Math.max(start, finalTime)
        else if (data?.status !== 'running' && Number.isFinite(dataTime)) end = Math.max(start, dataTime)
        else if (location.step.end !== undefined) {
          const endTime = Number(location.step.end.time)
          if (Number.isFinite(endTime)) end = Math.max(start, endTime)
        }
        timings.set(node.key, { start, end })
      }
      return timings
    }

    /** A normalized one-line text value. */
    function normalizeText(value) {
      return String(value ?? '').replace(/\s+/g, ' ').trim()
    }

    /** The final path component for compact Claude-style file labels. */
    function basename(value) {
      const text = normalizeText(value).replace(/[\\/]+$/, '')
      if (text === '') return ''
      const parts = text.split(/[\\/]/)
      return parts[parts.length - 1] || text
    }

    /** Coerce an unknown timestamp; null means the value cannot be used for timing. */
    function finiteTime(value) {
      const numeric = Number(value)
      return Number.isFinite(numeric) ? numeric : null
    }

    /**
     * Claude-style row presentation for one tool name and lifecycle state.
     * `summary` hides the generic tool title so the human description stands alone,
     * `label` replaces the title with a verb before the summary, and `keep` leaves
     * the host's own title for tool families this plugin does not know.
     */
    function toolPresentation(toolName, state) {
      const settled = state === 'ok'
      if (toolName === 'bash' || toolName === 'pwsh') {
        return settled
          ? { mode: 'summary', label: 'Ran command' }
          : { mode: 'summary', label: 'Running command' }
      }
      const verbs = TOOL_VERBS[toolName]
      if (verbs === undefined) return { mode: 'keep', label: '' }
      return { mode: 'label', label: settled ? verbs[1] : verbs[0] }
    }

    /**
     * The visible group title for one Chat process group. While live, it follows
     * the current activity and file. Once settled it uses Claude's compact
     * "Worked for" / "Thought for" wording, so closed groups share the same
     * language and rhythm as the live titles.
     */
    function groupLabel(data) {
      const summary = data?.summary ?? {}
      if (data?.closed !== true) {
        if (summary.running === undefined || summary.running === null) return 'Thinking'
        const verb = GROUP_VERBS[summary.running] ?? 'Working'
        if (!GROUP_FILE_DETAIL.has(summary.running)) return verb
        const detail = basename(summary.runningDetail)
        return detail === '' ? verb : verb + ' ' + detail
      }
      const counts = Array.isArray(summary.counts) ? summary.counts : []
      if (counts.length === 0) return 'Thought for'
      if (counts.every(item => item.kind === 'context')) return 'Loaded context'
      return 'Worked for'
    }

    /** Start/end timestamps for one Chat node, or null when it has no usable time. */
    function nodeTiming(node) {
      if (node === null || node === undefined) return null
      if (node.kind === 'tool-call') {
        const block = node.data?.root
        if (block === null || block === undefined) return null
        if ('kind' in block) {
          return {
            start: finiteTime(block.callTime) ?? finiteTime(block.time),
            end: finiteTime(block.time),
          }
        }
        return { start: finiteTime(block.time), end: null }
      }
      if (node.kind === 'assistant-step') {
        const start = finiteTime(node.location?.step?.start?.time)
        let end = finiteTime(node.data?.finalNode?.time)
        if (end === null && node.data?.status !== 'running') end = finiteTime(node.data?.time)
        if (end === null) end = finiteTime(node.location?.step?.end?.time)
        return { start, end }
      }
      const start = finiteTime(node.location?.step?.start?.time) ?? finiteTime(node.data?.time)
      const end = finiteTime(node.data?.time) ?? finiteTime(node.location?.step?.end?.time)
      return { start, end }
    }

    /** Earliest start and latest recorded end across a group's members. */
    function computeGroupTiming(group, nodeStore) {
      let start = null
      let end = null
      const members = Array.isArray(group?.members) ? group.members : []
      for (const member of members) {
        const node = nodeStore?.get?.(member.key)
        const timing = nodeTiming(node)
        if (timing === null) continue
        if (timing.start !== null && (start === null || timing.start < start)) start = timing.start
        if (timing.end !== null && (end === null || timing.end > end)) end = timing.end
      }
      return { start, end }
    }

    function selectCurrentSession(state) {
      const ids = Array.isArray(state?.ids) ? state.ids : []
      for (const id of ids) {
        const row = state.byId?.[id]
        if (row !== undefined && (row.retainedBy?.mainView ?? 0) > 0) return id
      }
      return undefined
    }

    function cssEscape(value) {
      if (globalThis.CSS !== undefined && typeof globalThis.CSS.escape === 'function') return globalThis.CSS.escape(String(value))
      return String(value).replace(/["\\]/g, '\\$&')
    }

    function sessionRoot(currentSessionId) {
      if (currentSessionId === undefined) return null
      return document.querySelector('[data-conversation-session="' + cssEscape(currentSessionId) + '"]')
    }

    function setAttributeIfChanged(element, name, value) {
      if (element.getAttribute(name) !== value) element.setAttribute(name, value)
    }

    function removeAttributeIfPresent(element, name) {
      if (element.hasAttribute(name)) element.removeAttribute(name)
    }

    /** The summary element that follows the decorative separator inside a row. */
    function summaryElementAfter(content, separator) {
      if (separator === null) return null
      let seen = false
      for (const child of content.children) {
        if (seen) return child
        if (child === separator) seen = true
      }
      return null
    }

    /**
     * Tag the added/removed spans of a diff total so the stylesheet can keep
     * them colored while the row is collapsed and not hovered.
     */
    function annotateDiffTotals(content) {
      const marked = new Set()
      for (const child of content.children) {
        if (!/^\+\d+\s+-\d+$/.test(normalizeText(child.textContent))) continue
        for (const span of child.querySelectorAll('span')) {
          const text = normalizeText(span.textContent)
          if (/^\+\d+$/.test(text)) {
            setAttributeIfChanged(span, 'data-ccx-diff-added', '')
            removeAttributeIfPresent(span, 'data-ccx-diff-removed')
            marked.add(span)
          } else if (/^-\d+$/.test(text)) {
            setAttributeIfChanged(span, 'data-ccx-diff-removed', '')
            removeAttributeIfPresent(span, 'data-ccx-diff-added')
            marked.add(span)
          }
        }
      }
      for (const span of content.querySelectorAll('[data-ccx-diff-added],[data-ccx-diff-removed]')) {
        if (marked.has(span)) continue
        span.removeAttribute('data-ccx-diff-added')
        span.removeAttribute('data-ccx-diff-removed')
      }
    }

    /**
     * Whether a tool row was seen intersecting the browser viewport within the
     * last second. Translation requests are gated on this so opening a long
     * session does not submit every historical description at once.
     */
    function rowIsVisible(row) {
      if (typeof window === 'undefined' || typeof row.getBoundingClientRect !== 'function') return true
      const now = Date.now()
      const checked = ROW_VISIBILITY.get(row)
      if (checked !== undefined && now - checked.at < 1000) return checked.visible
      const rect = row.getBoundingClientRect()
      const visible = !(rect.width === 0 && rect.height === 0)
        && rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth
      ROW_VISIBILITY.set(row, { at: now, visible })
      return visible
    }

    const SHELL_COMMAND = /^(?:git|npm|npx|pnpm|yarn|bun|node|deno|python[\d.]*|pip\d*|cargo|go|dotnet|docker|kubectl|make|bash|sh|pwsh|powershell|sudo|cd|ls|pwd|cat|echo|printf|grep|rg|sed|awk|curl|wget|mkdir|rm|cp|mv|chmod|head|tail|wc|touch|tar|jq)(?:\s|$)/
    const POWERSHELL_COMMAND = /\b(?:Get|Set|New|Remove|Test|Invoke|Write|Read|Select|Where|ForEach|Out|Add|Start|Stop|Copy|Move|ConvertTo|ConvertFrom)-[A-Za-z]+\b/
    const POWERSHELL_START = new RegExp('^' + POWERSHELL_COMMAND.source, 'i')
    const COMMAND_SYNTAX = /^(?:[a-z][\w.-]*\s+--?\w|find\s+[.~\/]|#!|\$\s|\.\.?[\\/])/
    const CODE_STATEMENT = /^(?:(?:export\s+)?(?:const|let|var|function|class|import|def|async|await|return)\s|[\w$.]+\s*(?::=|=(?!=))|(?:if|for|while)\s*\()/
    const SUMMARY_FRAGMENTS = new RegExp([
      /```[\s\S]*?```|`[^`]+`/,
      /"[^"\n]*[\\/][^"\n]*"|'[^'\n]*[\\/][^'\n]*'/,
      /\b(?:https?|file):\/\/[^\s<>"'`]+/,
      /(?:\b[A-Za-z]:|\.\.?|~|\b[\w.-]+)?[\\/]+[^\s<>"'`]+/,
      /\b[\w$]+(?:\.[\w$]+)*\((?:[^()]|\([^()]*\))*\)/,
      /\b[\w-]+(?:\.[\w-]+)+\b|(?<!\S)\.[\w-]+\b/,
      /\b(?:npm|pnpm|yarn|bun|git|cargo|go|docker|dotnet)\s+(?:run\s+)?[\w:-]+/,
      POWERSHELL_COMMAND,
      /(?<!\S)--?[\w-]+(?:(?:=|\s+)(?:"[^"]*"|'[^']*'|(?!(?:and|or|to|for|in|on|with|from|using)\b)[^\s-]\S*))?/,
      /\$\{[^}]+\}|\$[\w:]+|\b\w+_\w+\b|\b[a-z]+[A-Z]\w*\b/,
    ].map(pattern => pattern.source).join('|'), 'g')
    const SUMMARY_MARKER = /__CCX\d+__/g

    function prepareSummary(text) {
      if (text.includes('__CCX') || SHELL_COMMAND.test(text) || POWERSHELL_START.test(text)
        || COMMAND_SYNTAX.test(text) || CODE_STATEMENT.test(text)) return null
      const fragments = new Map()
      const masked = text.replace(SUMMARY_FRAGMENTS, fragment => {
        const marker = `__CCX${fragments.size}__`
        fragments.set(marker, fragment)
        return marker
      })
      const prose = masked.replace(SUMMARY_MARKER, ' ')
      if (!/\p{L}/u.test(prose) || /`|=>/.test(prose)) return null
      return { masked, fragments }
    }

    function restoreSummary(value, fragments) {
      const restored = value.replace(SUMMARY_MARKER, marker => {
        const fragment = fragments.get(marker)
        fragments.delete(marker)
        return fragment ?? marker
      })
      if (fragments.size !== 0 || restored.includes('__CCX')) return undefined
      return restored
    }

    /**
     * Translate shell descriptions through the profile's built-in
     * cotTranslation service. Translation is optional: without the service,
     * the host summary remains unchanged.
     */
    function createSummaryTranslation({ getService, getLocale, onChange }) {
      const cache = new Map()
      const pending = new Set()
      const failed = new Set()
      const controller = new AbortController()
      let snapshot = null
      let lastRefreshAttempt = 0
      let refreshTask = null
      let disposed = false

      function refreshSnapshot() {
        if (refreshTask !== null) return refreshTask
        lastRefreshAttempt = Date.now()
        refreshTask = (async () => {
          const service = getService()
          if (service === undefined || service === null) return null
          const result = await service.limits(controller.signal)
          if (disposed || result?.ok !== true) return null
          const previous = snapshot
          snapshot = result.value
          if (previous === null
            || previous.maxTextChars !== snapshot.maxTextChars
            || previous.preferences?.provider !== snapshot.preferences?.provider
            || previous.preferences?.targetLanguage !== snapshot.preferences?.targetLanguage) onChange()
          return snapshot
        })().catch(() => null).finally(() => {
          refreshTask = null
        })
        return refreshTask
      }

      function lookup(text, sessionId, allowRequest = true) {
        if (disposed || text === '') return undefined
        const service = getService()
        if (service === undefined || service === null) return undefined
        if (allowRequest && Date.now() - lastRefreshAttempt >= 30_000) void refreshSnapshot()
        if (snapshot === null) return undefined
        const configured = snapshot.preferences?.targetLanguage
        const target = configured === 'auto' ? getLocale() : configured
        if (typeof target !== 'string' || target === '') return undefined
        // English-to-English translation would only add requests; skip it.
        if (/^en(?:[-_]|$)/i.test(target)) return undefined
        const maxTextChars = Number(snapshot.maxTextChars) || 4000
        if (text.length > maxTextChars) return undefined
        if (/^zh(?:[-_]|$)/i.test(target) && /[\u3400-\u9fff]/.test(text)) return undefined
        const provider = snapshot.preferences?.provider
        if (typeof provider !== 'string' || provider === '') return undefined
        const key = provider + '\u0000' + target + '\u0000' + text
        const cached = cache.get(key)
        if (cached !== undefined) return cached
        const requestAllowed = typeof allowRequest === 'function' ? allowRequest() : allowRequest
        if (requestAllowed === false) return undefined
        if (pending.has(key) || failed.has(key)) return undefined
        const prepared = prepareSummary(text)
        if (prepared === null || prepared.masked.length > maxTextChars) return undefined
        pending.add(key)
        const request = { text: prepared.masked, provider, targetLanguage: target }
        if (sessionId !== undefined) request.sessionId = sessionId
        Promise.resolve(service.translate(request, controller.signal)).then((result) => {
          if (disposed) return
          const translated = result?.ok === true && typeof result.value === 'string'
            ? restoreSummary(normalizeText(result.value), prepared.fragments)
            : undefined
          if (translated) {
            cache.set(key, translated)
            onChange()
          } else {
            failed.add(key)
          }
        }).catch(() => {
          if (!disposed) failed.add(key)
        }).finally(() => {
          pending.delete(key)
        })
        return undefined
      }

      function dispose() {
        disposed = true
        controller.abort()
        cache.clear()
        pending.clear()
        failed.clear()
      }

      return { lookup, dispose }
    }

    function annotateThoughts({ root, timings, t }) {
      if (root === null || root === undefined) return
      const rows = root.querySelectorAll(THOUGHT_SELECTOR)
      if (rows.length === 0) return
      const now = Date.now()
      for (const row of rows) {
        const header = row.querySelector(ROW_SELECTOR)
        if (header === null) continue
        const state = row.getAttribute('data-state') === 'running' ? 'running' : 'done'
        const nodeKey = row.closest('[data-chat-node-key]')?.getAttribute('data-chat-node-key')
        const timing = nodeKey !== null && nodeKey !== undefined ? timings.get(nodeKey) : undefined
        let elapsedMs = null
        if (state === 'running') {
          if (timing !== undefined && Number.isFinite(timing.start)) {
            elapsedMs = now - timing.start
          } else {
            let started = ROW_STARTED_AT.get(row)
            if (started === undefined) {
              started = now
              ROW_STARTED_AT.set(row, started)
            }
            elapsedMs = now - started
          }
        } else if (timing !== undefined && Number.isFinite(timing.start) && Number.isFinite(timing.end)) {
          elapsedMs = timing.end - timing.start
        } else if (ROW_STARTED_AT.has(row)) {
          elapsedMs = now - ROW_STARTED_AT.get(row)
        }

        const info = thoughtInfo(state, elapsedMs)
        const expanded = row.hasAttribute('data-expanded')
        const visible = info.kind === 'running'
          ? info.base
          : info.base + (expanded ? '  ⌄' : '  ›')
        const action = expanded ? t('aria.collapse') : t('aria.expand')
        let aria
        if (info.kind === 'running') {
          aria = info.seconds >= 1
            ? t('aria.running', { elapsed: formatElapsed(info.seconds) })
            : t('aria.runningShort')
        } else if (info.seconds === null) {
          aria = t('aria.doneGeneric', { action })
        } else {
          aria = t('aria.done', { elapsed: formatElapsed(info.seconds), action })
        }

        setAttributeIfChanged(row, 'data-ccx-thought', info.kind)
        setAttributeIfChanged(header, 'data-ccx-label', visible)
        if (!ORIGINAL_ARIA.has(header)) ORIGINAL_ARIA.set(header, header.getAttribute('aria-label'))
        if (header.getAttribute('aria-label') !== aria) header.setAttribute('aria-label', aria)
      }
    }

    /**
     * Annotate one ToolRow. The title span is the first leaf of the TextShimmer
     * content; the summary follows the optional decorative separator. The plugin
     * only touches the title text, a data attribute on the separator, optional
     * translated-summary/diff-total attributes, and outcome attributes, so file
     * buttons and expanded cards stay host-owned.
     */
    function annotateTool(row, t, translateSummary) {
      const toolName = row.getAttribute('data-tool')
      if (toolName === null) return
      const state = row.getAttribute('data-state') ?? 'ok'
      const disclosure = row.querySelector(ROW_SELECTOR)
      if (disclosure === null) return
      const shimmer = disclosure.children[1]
      const content = shimmer?.firstElementChild
      const title = content?.firstElementChild
      if (content === undefined || content === null || title === undefined || title === null) return
      const presentation = toolPresentation(toolName, state)
      title.setAttribute('data-ccx-title', '')
      let separator = null
      for (const child of content.children) {
        if (child === title) continue
        if (child.hasAttribute('data-shimmer-decoration')) {
          separator = child
          child.setAttribute('data-ccx-sep', '')
          break
        }
      }
      let summary = ''
      for (const child of content.children) {
        if (child === title || child === separator) continue
        summary += child.textContent ?? ''
      }
      const summaryElement = summaryElementAfter(content, separator)
      let mode = presentation.mode
      let label = presentation.label
      if (mode === 'summary' && summary.trim() === '') {
        mode = 'label'
        label = label === '' ? 'Running command' : label
      }
      if (mode === 'label') {
        if (!TOOL_TITLE_ORIGINAL.has(title)) TOOL_TITLE_ORIGINAL.set(title, title.textContent ?? '')
        if ((title.textContent ?? '') !== label) title.textContent = label
      } else if (TOOL_TITLE_ORIGINAL.has(title) && (title.textContent ?? '') !== TOOL_TITLE_ORIGINAL.get(title)) {
        title.textContent = TOOL_TITLE_ORIGINAL.get(title) ?? ''
      }
      if (summaryElement !== null) {
        const original = (summaryElement.textContent ?? '').trim()
        const translated = mode === 'summary' && translateSummary !== undefined && original !== ''
          ? translateSummary(original, () => rowIsVisible(row)) ?? ''
          : ''
        if (translated !== '' && translated !== original) {
          setAttributeIfChanged(summaryElement, 'data-ccx-summary-text', translated)
        } else {
          removeAttributeIfPresent(summaryElement, 'data-ccx-summary-text')
        }
      }
      annotateDiffTotals(content)
      row.setAttribute('data-ccx-tool', mode)
      if (state === 'error') {
        setAttributeIfChanged(disclosure, 'data-ccx-outcome', 'Failed')
      } else if (state === 'stopped') {
        setAttributeIfChanged(disclosure, 'data-ccx-outcome', 'Stopped')
      } else {
        removeAttributeIfPresent(disclosure, 'data-ccx-outcome')
      }
    }

    function annotateTools({ root, t, translateSummary }) {
      if (root === null || root === undefined) return
      for (const row of root.querySelectorAll(TOOL_SELECTOR)) annotateTool(row, t, translateSummary)
    }

    /**
     * Annotate one process group header from the live Conversation group
     * snapshot. The group's own body remains the host's, so expansion, scrolling,
     * and nested tool cards keep working exactly as before.
     */
    function annotateGroups({ root, grouped, nodeStore, t }) {
      if (root === null || root === undefined || grouped === undefined || grouped === null) return
      const now = Date.now()
      for (const groupElement of root.querySelectorAll(GROUP_SELECTOR)) {
        const key = groupElement.getAttribute('data-chat-group-key')
        const button = groupElement.firstElementChild?.querySelector('button')
        if (key === null || button === null || button === undefined) continue
        const source = grouped.groupSource?.(key)
        const snapshot = source?.getSnapshot?.()
        if (snapshot === undefined || snapshot === null) continue
        const data = snapshot.data ?? {}
        const closed = data.closed === true
        const label = groupLabel(data)
        const timing = computeGroupTiming(snapshot, nodeStore)
        let observed = GROUP_OBSERVED.get(groupElement)
        if (!closed) {
          if (observed === undefined) {
            observed = { start: timing.start ?? now, last: now }
            GROUP_OBSERVED.set(groupElement, observed)
          } else {
            if (observed.start === null && timing.start !== null) observed.start = timing.start
            observed.last = now
          }
        }
        let elapsedMs = null
        if (closed) {
          const start = timing.start ?? observed?.start ?? null
          const end = timing.end ?? observed?.last ?? null
          if (start !== null && end !== null) elapsedMs = Math.max(0, end - start)
        } else {
          const start = timing.start ?? observed?.start ?? now
          elapsedMs = Math.max(0, now - start)
        }
        let time = ''
        if (elapsedMs !== null) {
          const seconds = closed
            ? Math.max(1, Math.round(elapsedMs / 1000))
            : Math.max(0, Math.floor(elapsedMs / 1000))
          time = formatElapsed(seconds)
        }
        const displayLabel = closed && time === '' ? label.replace(/ for$/, '') : label
        const expanded = button.getAttribute('aria-expanded') === 'true'
        const action = expanded ? t('aria.collapse') : t('aria.expand')
        let aria
        if (closed) {
          aria = time === ''
            ? t('aria.groupGeneric', { label: displayLabel, action })
            : t('aria.groupDone', { label: displayLabel, elapsed: time, action })
        } else {
          aria = time === ''
            ? t('aria.groupGeneric', { label: displayLabel, action })
            : t('aria.groupRunning', { label: displayLabel, elapsed: time, action })
        }
        setAttributeIfChanged(button, 'data-ccx-group', closed ? 'closed' : 'live')
        setAttributeIfChanged(button, 'data-ccx-group-label', displayLabel)
        setAttributeIfChanged(button, 'data-ccx-group-time', time)
        setAttributeIfChanged(button, 'data-ccx-group-text', time === '' ? displayLabel : displayLabel + ' ' + time)
        if (!ORIGINAL_ARIA.has(button)) ORIGINAL_ARIA.set(button, button.getAttribute('aria-label'))
        if (button.getAttribute('aria-label') !== aria) button.setAttribute('aria-label', aria)
      }
    }

    function cleanupOverlay() {
      if (typeof document === 'undefined') return
      for (const row of document.querySelectorAll('[data-ccx-thought]')) row.removeAttribute('data-ccx-thought')
      for (const header of document.querySelectorAll('[data-ccx-label]')) {
        const original = ORIGINAL_ARIA.get(header)
        if (original === null || original === undefined) header.removeAttribute('aria-label')
        else header.setAttribute('aria-label', original)
        header.removeAttribute('data-ccx-label')
      }
      for (const button of document.querySelectorAll('[data-ccx-group]')) {
        const original = ORIGINAL_ARIA.get(button)
        if (original === null || original === undefined) button.removeAttribute('aria-label')
        else button.setAttribute('aria-label', original)
        button.removeAttribute('data-ccx-group')
        button.removeAttribute('data-ccx-group-label')
        button.removeAttribute('data-ccx-group-time')
        button.removeAttribute('data-ccx-group-text')
      }
      for (const row of document.querySelectorAll('[data-ccx-tool]')) row.removeAttribute('data-ccx-tool')
      for (const title of document.querySelectorAll('[data-ccx-title]')) {
        if (TOOL_TITLE_ORIGINAL.has(title)) title.textContent = TOOL_TITLE_ORIGINAL.get(title) ?? ''
        title.removeAttribute('data-ccx-title')
      }
      for (const separator of document.querySelectorAll('[data-ccx-sep]')) separator.removeAttribute('data-ccx-sep')
      for (const disclosure of document.querySelectorAll('[data-ccx-outcome]')) disclosure.removeAttribute('data-ccx-outcome')
      for (const summary of document.querySelectorAll('[data-ccx-summary-text]')) summary.removeAttribute('data-ccx-summary-text')
      for (const span of document.querySelectorAll('[data-ccx-diff-added]')) span.removeAttribute('data-ccx-diff-added')
      for (const span of document.querySelectorAll('[data-ccx-diff-removed]')) span.removeAttribute('data-ccx-diff-removed')
    }

    const CSS = `
      /* Reasoning row: one Claude-style status line; the body stays host-owned. */
      [data-variant="think"][data-ccx-thought]{height:auto!important;min-height:0}
      [data-variant="think"][data-ccx-thought]:not([data-expanded]){height:34px!important;contain:none!important}
      [data-variant="think"][data-ccx-thought] [data-disclosure-header]{min-height:0!important}
      [data-variant="think"][data-ccx-thought] [data-disclosure-row]{display:flex!important;align-items:center;gap:7px;height:auto!important;min-height:30px;padding:4px 3px!important;overflow:hidden!important;border-radius:8px;color:var(--dsw-alias-label-primary)!important;font-weight:500!important;cursor:pointer}
      [data-variant="think"][data-ccx-thought] [data-disclosure-row]:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent)!important;color:var(--dsw-alias-label-primary)!important}
      [data-variant="think"][data-ccx-thought] [data-disclosure-row]>*{display:none!important}
      [data-variant="think"][data-ccx-thought] [data-disclosure-row]::before{content:"✻";flex:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:20px;font-size:17px;line-height:20px;font-weight:400;color:var(--dsw-alias-state-warn-primary,var(--dsw-alias-brand-primary));transform-origin:50% 50%}
      [data-variant="think"][data-ccx-thought][data-state="running"] [data-disclosure-row]::before{animation:ccx-thought-spin 1.15s steps(8,end) infinite}
      [data-variant="think"][data-ccx-thought] [data-disclosure-row]::after{content:attr(data-ccx-label);flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--dsh-content-font-size-secondary,13px);line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}

      /* Process group header: Claude's three dots + activity + elapsed time. */
      [data-step-process] > div > button[data-ccx-group]{display:flex!important;width:100%;align-items:center;gap:7px;max-width:100%;min-height:26px;padding:2px 0!important;border:0;background:none;color:var(--dsw-alias-label-primary)!important;font:inherit;font-size:var(--dsh-content-font-size-secondary,13px);line-height:20px;text-align:left;cursor:pointer}
      [data-step-process] > div > button[data-ccx-group] > *{display:none!important}
      [data-step-process] > div > button[data-ccx-group]::before{content:"•••";flex:none;width:18px;font-size:12px;line-height:20px;letter-spacing:1px;color:var(--dsw-alias-state-warn-primary,#de8a3a);font-weight:700;transform:translateY(-1px)}
      [data-step-process] > div > button[data-ccx-group="closed"]::before{color:var(--dsw-alias-label-caption,#9a9a9a);opacity:.8}
      [data-step-process] > div > button[data-ccx-group="live"]::before{animation:ccx-trajectory-pulse 1.2s ease-in-out infinite}
      [data-step-process] > div > button[data-ccx-group]::after{content:attr(data-ccx-group-text) "  ⌄";flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:var(--dsh-content-font-size-secondary,13px);font-weight:500;line-height:20px;font-variant-numeric:tabular-nums}
      [data-step-process] > div > button[data-ccx-group][aria-expanded="true"]::after{content:attr(data-ccx-group-text) "  ⌃"}
      [data-step-process] > div > button[data-ccx-group]:hover{color:var(--dsw-alias-label-secondary)!important}

      /* Tool rows: Claude verbs replace generic tool titles; files, diffs and links stay host-owned. */
      [data-tool][data-ccx-tool]{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-base);padding:6px 10px;transition:border-color 120ms ease,background 120ms ease}
      [data-tool][data-ccx-tool]:hover{border-color:var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-label-primary) 2%,var(--dsw-alias-bg-base))}
      [data-tool][data-ccx-tool] [data-disclosure-row]{color:var(--dsw-alias-label-primary)!important;gap:0!important}
      [data-tool][data-ccx-tool] [data-disclosure-row] > :first-child{display:none!important}
      [data-tool][data-ccx-tool] [data-shimmer] > :last-child{display:none!important}
      [data-tool][data-ccx-tool="summary"] [data-ccx-title],
      [data-tool][data-ccx-tool="summary"] [data-ccx-sep],
      [data-tool][data-ccx-tool="label"] [data-ccx-sep]{display:none!important}
      [data-tool][data-ccx-tool="label"] [data-ccx-title]{margin-right:6px}
      [data-tool][data-ccx-tool] [data-disclosure-row][data-ccx-outcome]::after{content:attr(data-ccx-outcome);flex:none;margin-left:8px;color:var(--dsw-alias-state-error-primary,#d54b4b);font-size:var(--dsh-content-font-size-secondary,13px);font-weight:500;line-height:inherit;white-space:nowrap}
      [data-tool][data-ccx-tool][data-state="stopped"] [data-disclosure-row][data-ccx-outcome]::after{color:var(--dsw-alias-label-tertiary)}
      /* Machine-translated shell descriptions replace the visible host summary without touching it. */
      [data-tool][data-ccx-tool="summary"] [data-ccx-summary-text] > *{display:none!important}
      [data-tool][data-ccx-tool="summary"] [data-ccx-summary-text]::after{content:attr(data-ccx-summary-text);display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom}
      /* Diff totals stay colored at rest instead of only on hover or while expanded. */
      [data-tool][data-ccx-tool] [data-ccx-diff-added]{color:var(--dsw-alias-state-success-primary)!important}
      [data-tool][data-ccx-tool] [data-ccx-diff-removed]{color:var(--dsw-alias-state-error-primary)!important}

      @keyframes ccx-thought-spin{to{transform:rotate(360deg)}}
      @keyframes ccx-trajectory-pulse{0%,100%{opacity:.55}50%{opacity:1}}
      @media (prefers-reduced-motion:reduce){
        [data-variant="think"][data-ccx-thought][data-state="running"] [data-disclosure-row]::before,
        [data-step-process] > div > button[data-ccx-group="live"]::before{animation:none}
      }
    `

    /**
     * Subscribe to the current session's Chat and Conversation snapshots, then
     * enhance the host DOM after each render. The DOM observer also follows
     * disclosure switches made by the host's own click handlers.
     */
    const TrajectoryEnhancer = memo(function TrajectoryEnhancer({
      useSessions, getChat, getConversation, getTranslationService, getLocale, t,
    }) {
      const currentSessionId = useSessions(selectCurrentSession)
      const chatSource = useMemo(
        () => currentSessionId !== undefined ? getChat(currentSessionId) : undefined,
        [currentSessionId, getChat])
      const chat = useMemo(() => {
        if (chatSource === undefined || chatSource === null) return EMPTY_SOURCE
        return {
          subscribe: listener => chatSource.subscribe(listener),
          getSnapshot: () => chatSource.getSnapshot() ?? null,
        }
      }, [chatSource])
      const chatSnapshot = useSyncExternalStore(chat.subscribe, chat.getSnapshot)
      const conversationBinding = useMemo(
        () => currentSessionId !== undefined ? getConversation(currentSessionId) : undefined,
        [currentSessionId, getConversation])
      const conversation = useMemo(() => {
        if (conversationBinding === undefined || conversationBinding === null) return EMPTY_SOURCE
        return {
          subscribe: listener => conversationBinding.snapshot.subscribe(listener),
          getSnapshot: () => conversationBinding.snapshot.getSnapshot() ?? null,
        }
      }, [conversationBinding])
      const conversationSnapshot = useSyncExternalStore(conversation.subscribe, conversation.getSnapshot)
      const timings = useMemo(() => computeThoughtTimings(chatSnapshot), [chatSnapshot])
      const grouped = conversationSnapshot?.views?.grouped?.('chat')
      const scanRef = useRef(() => {})
      const translationRef = useRef(undefined)

      useEffect(() => {
        const manager = createSummaryTranslation({
          getService: getTranslationService,
          getLocale,
          onChange: () => scanRef.current(),
        })
        translationRef.current = manager
        return () => {
          manager.dispose()
          translationRef.current = undefined
        }
      }, [getTranslationService, getLocale])

      useEffect(() => {
        scanRef.current = () => {
          const root = sessionRoot(currentSessionId)
          if (root === null) return
          annotateThoughts({ root, timings, t })
          annotateGroups({ root, grouped, nodeStore: chatSnapshot?.nodes, t })
          annotateTools({
            root,
            t,
            translateSummary: (text, requestAllowed) => translationRef.current?.lookup(text, currentSessionId, requestAllowed),
          })
        }
        scanRef.current()
      })

      useEffect(() => {
        const observer = new MutationObserver(() => scanRef.current())
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: [
            'data-state', 'data-expanded', 'data-chat-node-key', 'data-conversation-session',
            'data-tool', 'data-chat-group-key',
          ],
        })
        const timer = window.setInterval(() => scanRef.current(), 1000)
        return () => {
          observer.disconnect()
          window.clearInterval(timer)
          cleanupOverlay()
        }
      }, [])

      return h('style', null, CSS)
    })

    factory.test = {
      formatElapsed,
      thoughtInfo,
      computeThoughtTimings,
      selectCurrentSession,
      normalizeText,
      basename,
      toolPresentation,
      groupLabel,
      nodeTiming,
      computeGroupTiming,
      createSummaryTranslation,
      messages: { zh, en },
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'uiConversation', 'remote'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'claude-style-trajectory: locale')
        // Tool descriptions reuse the built-in reasoning machine translation
        // service when that plugin is enabled; this dependency stays optional.
        let toolTranslationService
        ctx.inject(['remote', 'remote:cotTranslation'], (scope) => {
          toolTranslationService = scope.remote.cotTranslation
          scope.effect(() => () => { toolTranslationService = undefined }, 'claude-style-trajectory: tool translation')
        })
        const getTranslationService = () => toolTranslationService
        const getLocale = () => ctx.locale.getSnapshot().active

        const getChat = (sessionId) => {
          const binding = ctx.sessions.binding(sessionId)
          if (binding === undefined) return undefined
          try {
            return ctx.uiConversation.binding(binding).target('chat')
          } catch {
            return undefined
          }
        }
        const getConversation = (sessionId) => {
          const binding = ctx.sessions.binding(sessionId)
          if (binding === undefined) return undefined
          try {
            return ctx.uiConversation.binding(binding)
          } catch {
            return undefined
          }
        }
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'claude-style-trajectory-overlay',
          order: 1,
          locale: NS,
          inject: () => ({ getChat, getConversation, getTranslationService, getLocale }),
        }, TrajectoryEnhancer))
      },
    }
  },
})

import { createHash } from 'node:crypto'
import { budgetOf } from './efficiency.js'

const digest = value => createHash('sha256').update(value).digest('hex')
const verifier = /(?:^|[\s'"/\\_.-])(?:verify|validate|audit|check|preview|inspect|debug|render|compare|assert)(?:[_.-][\w.-]*)?\.(?:[cm]?js|ts|py|ps1|sh)\b/i
const helper = /(?:^|[\s'"/\\_.-])(?:decode|extract|dump|probe|peek|fetch|inspect|parse|unpack)(?:[_.-][\w.-]*)?\.(?:[cm]?js|ts|py|ps1|sh)\b/i
const tests = /\b(?:pytest|vitest|jest|playwright test|node --test|(?:mvnw?|gradlew?|npm|pnpm|yarn|cargo|go|dotnet)(?:\.cmd|\.bat)?\b[^\r\n;|&]{0,180}?\b(?:build|test|verify|lint|check|package|compile|typecheck))\b/i
const preview = /--screenshot|--dump-dom|Page\.captureScreenshot|\b(?:get_pixmap|ExportAsFixedFormat|render_docx)\b/i
const evidence = /\b(?:BUILD SUCCESS(?:FUL)?|[1-9]\d* passed|Tests run: [1-9]\d*|built in \d+(?:\.\d+)?(?:ms|s)?|compiled successfully|body_(?:text_)?equal["']?\s*[:=]\s*true|required_checked[ :=]+[1-9]\d*\s+missing[ :=]+0)\b|^# pass [1-9]/im
const defect = /AssertionError|\b[1-9]\d* failed\b|\bmissing["']?\s*[:= ]\s*[1-9]|\b(?:body_(?:text_)?equal|match|allmust)["']?\s*[:=]\s*false\b/i
const broken = /\b(?:Syntax|Attribute|Name|Type|Index|Value|Import|ModuleNotFound|FileNotFound|UnicodeEncode|Reference)Error:|renderer unavailable|command not found|not recognized as/i

export function purpose(exec, script, edit) {
  const args = exec.arguments ?? {}
  const file = args.file_path ?? args.path ?? args.file ?? ''
  const source = script || String(file)
  const session = source.match(/\bsession-[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/i)?.[0]
  const target = String(file || source.match(/(?:^|[\s'"(=])([^\s'"()]+\.(?:html?|pdf|docx|xlsx|pptx|csv|json|xml|sql|md|txt))(?=$|[\s'"),;])/i)?.[1] || '')
  const render = /^(?:read_image|document_render|document_convert)$/.test(exec.name) || preview.test(script)
  const checking = verifier.test(source) || !edit && /\bZipFile\]::OpenRead\(|\bpandoc\b[^\r\n;]*\s(?:-t\s+|--to[= ])(?:plain|gfm|markdown|json)\b|\b(?:ZipFile|load_workbook)\(.{0,90}\).*\b(?:assert|testzip)\b/i.test(source)
  const extracting = !render && (session || /session\.v\d+\.jsonl|\bzstdDecompress|\bsession-output\.js\b/i.test(source) || helper.test(source) && !checking)
  const test = !edit && tests.exec(script)?.[0]
  const composing = script.length > 1000 && /(?:=\s*[`'"]|@['"]\r?\n)\s*(?:<\?xml[^>]*>\s*)?<(?:svg|html|!doctype html)\b/i.test(script)
  const phase = extracting ? '准备' : render || checking || test ? '验证' : edit || composing ? '生成' : /^(?:Remove-Item|rm)\s/i.test(script.trim()) ? '收尾' : '准备'
  const probe = phase === '准备' && (exec.name === 'read' || exec.name === 'glob' || /(?:^|[;\s|])(?:Get-Content|Get-ChildItem|Get-Command|Select-String|Get-Item|Test-Path|cat|ls|dir|rg|grep|head|tail|git\s+(?:status|diff|grep))\s/i.test(script+' '))
  const label = extracting ? '提取资料' : render ? '预览' : checking ? '内容核验' : test ? '构建或测试' : probe ? '探查' : phase
  const scriptTarget = source.match(/[\w./\\-]+\.(?:py|[cm]?js|ts|ps1|sh)\b/i)?.[0]
  const subject = session || target || test || scriptTarget || (probe ? digest(script.trim()) : exec.name)
  const key = digest(JSON.stringify([args.cwd,args.workdir,args.env,label,subject]))
  const checkKey = phase === '验证' ? digest(JSON.stringify([key,exec.name,script.trim(),file])) : key
  return {phase,label,probe,key,checkKey,scriptId:scriptTarget && digest(scriptTarget),auxiliary:Boolean(extracting || checking || render),checking,render}
}

function remember(collection, key, value) {
  collection.set(key,value)
  if (collection.size > 64) collection.delete(collection.keys().next().value)
}

function observeLookup(review,exec,script,output) {
  const args = exec.arguments ?? {}
  if (args.env || args.cwd || args.workdir || args.offset != null || args.limit != null || !output.trim()) return
  const listing = /^(?:ls|dir|Get-ChildItem)(?:\s+-(?:Force|Name))*$/i.test(script.trim())
  const glob = exec.name === 'glob' && !args.path && /^[\w.*{},-]+$/.test(args.pattern ?? '')
  if (listing || glob) {
    if (listing && review.globbed || glob && review.listed) {
      review.overlaps = (review.overlaps ?? 0) + 1
    }
    if (listing) review.listed = true
    else review.globbed = true
  }
  const match = /^(cat|Get-Content|Test-Path)\s+(?:-LiteralPath\s+)?([\w./-]+)$/i.exec(script.trim())
  const read = exec.name === 'read' || match && !/^Test-Path$/i.test(match[1])
  const target = match?.[2] ?? (exec.name === 'read' ? args.file_path ?? args.path : exec.name === 'glob' && !args.path ? args.pattern : '')
  if (!target || !/^[\w./-]+$/.test(target) || target.startsWith('-')) return
  const name = target.replace(/^\.\//,'')
  const lookups = review.lookups ??= new Map()
  const method = match?.[1].toLowerCase() ?? exec.name
  const key = digest(JSON.stringify([name,read ? output.trimEnd() : 'exists']))
  if (!read && !(exec.name === 'glob' ? output.trim() === name : /^true$/i.test(output.trim()))) return
  if (lookups.has(key) && lookups.get(key) !== method) {
    review.overlaps = (review.overlaps ?? 0) + 1
  }
  remember(lookups,key,method)
  if (read) remember(lookups,digest(JSON.stringify([name,'exists'])),method)
}

export function recordProgress(review, task, exec, script, output, error, edit, outcome) {
  if (edit || !task.probe || error || /[;&|\r\n]/.test(script)) {
    review.lookups?.clear()
    review.globbed = review.listed = false
  } else if (!error && outcome !== 'empty') observeLookup(review,exec,script,output)
  if (task.probe) review.probed = true
  if (outcome === 'empty' || outcome === 'blocked') return
  const goals = review.goals ??= new Map()
  const goal = goals.get(task.key) ?? {failures:0, broken:0}
  remember(goals,task.key,goal)
  review.goal = goal
  review.purpose = task.label
  const mismatch = outcome === 'defect' || task.phase === '验证' && defect.test(output)
  if (edit && !task.auxiliary) {
    review.observations?.clear()
    review.passes?.clear()
    review.hasEvidence = review.closingActive = false
    review.revision = review.closing = undefined
    review.failuresSeen?.clear()
  }
  if (error || mismatch) {
    const failures = review.failuresSeen ??= new Map()
    const reason = digest(JSON.stringify([task.key,script,output.slice(-1024)]))
    if (failures.has(reason)) review.repeatFailures = (review.repeatFailures ?? 0) + 1
    remember(failures,reason,true)
    review.closingActive = false
    goal.failures++
    goal.broken = task.checking && !mismatch && broken.test(output) ? goal.broken + 1 : 0
    if (mismatch) review.defects ??= new Set()
    if (mismatch && review.defects.size < 64) review.defects.add(task.checkKey)
    if (task.phase === '验证') {
      review.passes?.delete(task.checkKey)
      review.hasEvidence = Boolean(review.passes?.size)
      review.observations?.clear()
    }
    if (!review.problem || goal.broken >= 2 || goal.failures >= review.problem.failures) review.problem = goal
    return
  }
  const passed = task.phase === '验证' && evidence.test(output)
  const saved = /^\s*(?:saved|created|exported)[ :]+[^\r\n]+\.\w{1,10}\b/im.test(output)
  const changed = edit && !task.auxiliary || saved && !task.auxiliary
  const read = !edit && task.phase === '准备' && output.trim() && !/^\[exit code: 0\]$/i.test(output.trim())
  const inspection = task.phase === '验证' && !edit && output.trim() && !/^\[exit code: 0\]$/i.test(output.trim())
  if (!changed && !passed && !read && !inspection && !(task.render && !edit)) return
  if (changed || passed) review.substantive = true
  if (passed) review.defects?.delete(task.checkKey)
  goals.delete(task.key)
  if (review.problem === goal) review.problem = undefined
  review.goal = undefined
  const seen = review.observations ??= new Map()
  const fingerprint = digest(JSON.stringify([task.key,exec.name,exec.arguments,output]))
  if (!changed && seen.has(fingerprint)) {
    if (task.probe) review.repeatProbes = (review.repeatProbes ?? 0) + 1
    if (passed) review.repeatPasses = (review.repeatPasses ?? 0) + 1
    return
  }
  if (changed) {
    seen.clear()
    review.hasChange = true
    review.hasEvidence = false
    review.closingActive = false
    review.closing = undefined
    review.passes = new Set()
  }
  remember(seen,fingerprint,true)
  if (passed) {
    review.hasEvidence = true
    review.passes ??= new Set()
    if (review.passes.size < 32) review.passes.add(task.checkKey)
  }
  review.advanced = true
}

export function finishProgress(review, clock) {
  if (!clock || !clock.responses || review.lastResponse === clock.responses) return
  review.lastResponse = clock.responses
  if (review.substantive || !review.probed) review.probeRounds = 0
  else review.probeRounds = (review.probeRounds ?? 0) + 1
  review.probed = review.substantive = false
  if (review.advanced) {
    review.idle = 0
  } else if (review.stepTools) {
    review.idle = (review.idle ?? 0) + 1
  }
  review.advanced = false
  const signals = clock.signals ??= new Set()
  if (review.overlaps) signals.add('跨工具探查')
  if (review.fineTune || review.detailedVisual || clock.risky || clock.detailed || !review.idle) return
  const [warn,stall] = clock.strategy === '深入' ? [5,8] : clock.strategy === '轻量' ? [2,3] : [3,5]
  const limit = !clock.usage.missing && budgetOf(clock).value
  if (clock.implement && !review.closingActive && review.probeRounds >= stall) signals.add('连续探查')
  if (review.closingActive && (review.idle >= warn || limit && clock.output - review.closingOutput >= limit * 0.2)) signals.add('收尾停滞')
  if (review.idle >= stall || review.idle >= 2 && limit && clock.output >= 1.5 * limit) signals.add('进展停滞')
  else if (review.idle >= warn) signals.add('进展核对')
}

export function checkClosing(review,clock) {
  const eligible = !clock?.risky && !clock?.readOnly && !clock?.streak && !review.defects?.size && !review.failedCheck && !review.fineTune && !review.detailedVisual
  const document = review.document && review.target && review.revision?.rendered && /一致|无缺失/.test(review.revision.check)
  const visual = review.visual && review.layoutChecked && review.imagesSinceEdit
  const checked = review.hasChange && review.hasEvidence && (review.passes?.size >= 2 || visual)
  return Boolean(eligible && (review.document ? document : checked))
}

export function progressHint(review, clock) {
  if (!clock || clock.end != null) return ''
  const signals = clock.signals ??= new Set()
  const goal = review.problem
  review.problem = undefined
  if (goal?.broken >= (clock.strategy === '深入' ? 3 : 2) && !goal.advised) {
    goal.advised = true
    review.fallbacks = (review.fallbacks ?? 0) + 1
    signals.add('核验降级')
    return '核验工具自身反复报错。停止调试该脚本，改用现成检查或直接回读关键项。真实缺陷仍需修复；证据不足明确标记未验证。'
  }
  if (goal?.failures >= (clock.strategy === '深入' ? 4 : 3) && !goal.switched && !goal.advised) {
    goal.switched = true
    signals.add('切换路径')
    return '同一目标多次失败。不要只改命令重试；换用已有工具或更简单的路径，保留必要验收并报告未解决的阻碍。'
  }
  return ''
}

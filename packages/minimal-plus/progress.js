import { createHash } from 'node:crypto'
import { budgetOf } from './efficiency.js'

const digest = value => createHash('sha256').update(value).digest('hex')
const verifier = /(?:^|[\s'"/\\_.-])(?:verify|validate|audit|check|preview|inspect|debug|render|compare|assert)(?:[_.-][\w.-]*)?\.(?:[cm]?js|ts|py|ps1|sh)\b/i
const helper = /(?:^|[\s'"/\\_.-])(?:decode|extract|dump|probe|peek|fetch|inspect|parse|unpack)(?:[_.-][\w.-]*)?\.(?:[cm]?js|ts|py|ps1|sh)\b/i
const tests = /\b(?:pytest|vitest|jest|playwright test|node --test|(?:mvnw?|gradlew?|npm|pnpm|yarn|cargo|go|dotnet)\s+(?:run\s+)?(?:build|test|verify|lint|check))\b/i
const preview = /--screenshot|--dump-dom|Page\.captureScreenshot|\b(?:get_pixmap|ExportAsFixedFormat|render_docx)\b/i
const evidence = /\b(?:BUILD SUCCESS(?:FUL)?|[1-9]\d* passed|Tests run: [1-9]|built in \d|compiled successfully|body_(?:text_)?equal["']?\s*[:=]\s*true|required_checked[ :=]+[1-9]\d*\s+missing[ :=]+0)\b|^# pass [1-9]/im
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
  const phase = extracting ? '准备' : render || checking || test ? '验证' : edit ? '生成' : /^(?:Remove-Item|rm)\s/i.test(script.trim()) ? '收尾' : '准备'
  const label = extracting ? '提取资料' : render ? '预览' : checking ? '内容核验' : test ? '构建或测试' : phase
  const scriptTarget = source.match(/[\w./\\-]+\.(?:py|[cm]?js|ts|ps1|sh)\b/i)?.[0]
  const scope = JSON.stringify([args.cwd,args.workdir,args.env,label,session || target || test || scriptTarget || exec.name])
  return {phase,label,key:digest(scope),scriptId:scriptTarget && digest(scriptTarget),auxiliary:Boolean(extracting || checking || render),checking,render}
}

function remember(collection, key, value) {
  collection.set(key,value)
  if (collection.size > 64) collection.delete(collection.keys().next().value)
}

export function recordProgress(review, task, exec, script, output, error, edit) {
  const goals = review.goals ??= new Map()
  const goal = goals.get(task.key) ?? {failures:0, broken:0}
  remember(goals,task.key,goal)
  review.goal = goal
  review.problem = undefined
  review.purpose = task.label
  const mismatch = task.phase === '验证' && defect.test(output)
  if (error || mismatch) {
    goal.failures++
    goal.broken = task.checking && !mismatch && broken.test(output) ? goal.broken + 1 : 0
    if (mismatch) review.defects ??= new Set()
    if (mismatch && review.defects.size < 64) review.defects.add(task.key)
    review.problem = goal
    return
  }
  const passed = task.phase === '验证' && evidence.test(output)
  const saved = /^\s*(?:saved|created|exported)[ :]+[^\r\n]+\.\w{1,10}\b/im.test(output)
  const changed = edit && !task.auxiliary || saved && !task.auxiliary
  const read = !edit && task.phase === '准备' && output.trim() && !/^\[exit code: 0\]$/i.test(output.trim())
  const inspection = task.phase === '验证' && !edit && output.trim() && !/^\[exit code: 0\]$/i.test(output.trim())
  if (!changed && !passed && !read && !inspection && !(task.render && !edit)) return
  if (passed) review.defects?.delete(task.key)
  goals.delete(task.key)
  review.goal = undefined
  const seen = review.observations ??= new Map()
  const fingerprint = digest(JSON.stringify([task.key,exec.name,changed ? exec.arguments : output,exec.arguments?.file_path]))
  if (seen.has(fingerprint)) return
  if (changed) {
    seen.clear()
    review.hasChange = true
    review.hasEvidence = false
    review.closingActive = false
  }
  remember(seen,fingerprint,true)
  if (passed) review.hasEvidence = true
  review.advanced = true
}

export function finishProgress(review, clock) {
  if (!clock || !clock.responses || review.lastResponse === clock.responses) return
  review.lastResponse = clock.responses
  if (review.advanced) {
    review.idle = 0
    review.idleStart = clock.output
  } else if (review.stepTools) {
    review.idle = (review.idle ?? 0) + 1
  }
  review.advanced = false
}

export function progressHint(review, clock) {
  if (!clock || clock.end != null) return ''
  const [warn,switchAt] = clock.strategy === '深入' ? [5,8] : clock.strategy === '轻量' ? [2,3] : [3,5]
  const signals = clock.signals ??= new Set()
  function hint(label,text) {
    if (signals.has(label)) return ''
    signals.add(label)
    return text
  }
  const goal = review.problem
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
  if (review.fineTune || review.detailedVisual || clock.risky) return ''
  const idle = review.idle ?? 0
  const limit = !clock.usage.missing && budgetOf(clock).value
  if (review.closingActive && idle && (idle >= warn || limit && clock.output - review.closingOutput >= limit * 0.2)) {
    return hint('收尾停滞','收尾后未见新增证据。停止非必要复核；只补缺项，有真实问题则修复，否则交付并说明未验证项。')
  }
  if (idle >= switchAt || idle >= 2 && limit && clock.output >= 1.5 * limit) {
    return hint('进展停滞',`连续 ${idle} 轮工具操作未见新成果。切换实现路径，避免重复生成辅助脚本，优先完成缺少的必交项。`)
  }
  if (idle >= warn) return hint('进展核对',`连续 ${idle} 轮未见新成果。复用已有结果，下一步直接解决阻碍或补齐验收证据。`)
  return ''
}

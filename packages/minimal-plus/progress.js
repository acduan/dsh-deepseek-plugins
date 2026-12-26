import { createHash } from 'node:crypto'
import { budgetOf, responseReference } from './efficiency.js'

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
  const probe = phase === '准备' && (exec.name === 'read' || /(?:^|[;\s|])(?:Get-Content|Get-ChildItem|Get-Command|Select-String|Get-Item|Test-Path|cat|ls|dir|rg|grep|head|tail|git\s+(?:status|diff|grep))\s/i.test(script+' '))
  const label = extracting ? '提取资料' : render ? '预览' : checking ? '内容核验' : test ? '构建或测试' : probe ? '探查' : phase
  const scriptTarget = source.match(/[\w./\\-]+\.(?:py|[cm]?js|ts|ps1|sh)\b/i)?.[0]
  const subject = session || target || test || scriptTarget || (probe ? digest(script.trim()) : exec.name)
  const scope = JSON.stringify([args.cwd,args.workdir,args.env,label,subject])
  return {phase,label,probe,key:digest(scope),scriptId:scriptTarget && digest(scriptTarget),auxiliary:Boolean(extracting || checking || render),checking,render}
}

function remember(collection, key, value) {
  collection.set(key,value)
  if (collection.size > 64) collection.delete(collection.keys().next().value)
}

export function recordProgress(review, task, exec, script, output, error, edit, outcome) {
  const batch = review.batch ??= {success:0,failed:0}
  if (task.probe) review.probed = true
  if (outcome === 'empty' || outcome === 'blocked') return
  const goals = review.goals ??= new Map()
  const goal = goals.get(task.key) ?? {failures:0, broken:0}
  remember(goals,task.key,goal)
  review.goal = goal
  review.purpose = task.label
  const mismatch = outcome === 'defect' || task.phase === '验证' && defect.test(output)
  if (error || mismatch) {
    batch.failed++
    if (mismatch) batch.defect = true
    review.closingActive = false
    goal.failures++
    goal.broken = task.checking && !mismatch && broken.test(output) ? goal.broken + 1 : 0
    if (mismatch) review.defects ??= new Set()
    if (mismatch && review.defects.size < 64) review.defects.add(task.key)
    if (!review.problem || goal.broken >= 2 || goal.failures >= review.problem.failures) review.problem = goal
    return
  }
  batch.success++
  const passed = task.phase === '验证' && evidence.test(output)
  const saved = /^\s*(?:saved|created|exported)[ :]+[^\r\n]+\.\w{1,10}\b/im.test(output)
  const changed = edit && !task.auxiliary || saved && !task.auxiliary
  const read = !edit && task.phase === '准备' && output.trim() && !/^\[exit code: 0\]$/i.test(output.trim())
  const inspection = task.phase === '验证' && !edit && output.trim() && !/^\[exit code: 0\]$/i.test(output.trim())
  if (!changed && !passed && !read && !inspection && !(task.render && !edit)) return
  if (changed || passed) review.substantive = true
  if (passed) review.defects?.delete(task.key)
  goals.delete(task.key)
  if (review.problem === goal) review.problem = undefined
  review.goal = undefined
  const seen = review.observations ??= new Map()
  const fingerprint = digest(JSON.stringify([task.key,exec.name,changed ? exec.arguments : output,exec.arguments?.file_path]))
  if (!changed && seen.has(fingerprint)) return
  if (changed) {
    seen.clear()
    batch.changed = true
    review.hasChange = true
    review.hasEvidence = false
    review.closingActive = false
    review.closing = undefined
    review.passes = new Set()
  }
  remember(seen,fingerprint,true)
  if (passed) {
    batch.verified = true
    review.hasEvidence = true
    review.passes ??= new Set()
    if (review.passes.size < 32) review.passes.add(task.key)
  }
  review.advanced = true
}

export function finishProgress(review, clock) {
  if (!clock || !clock.responses || review.lastResponse === clock.responses) return
  review.lastResponse = clock.responses
  const batch = review.batch
  review.batch = undefined
  review.lastBatch = batch
  if (batch) {
    review.batches = (review.batches ?? 0) + 1
    if (review.stepTools > 1) review.multi = (review.multi ?? 0) + 1
    if (batch.failed && batch.success) review.partial = (review.partial ?? 0) + 1
    if (batch.changed || batch.verified) review.milestones = (review.milestones ?? 0) + 1
    if (batch.changed && review.repairPending) {
      review.repairs = (review.repairs ?? 0) + 1
      review.repairPending = false
    }
    if (batch.defect) review.repairPending = true
    else if (batch.verified && !review.defects?.size) review.repairPending = false
    if (batch.changed && batch.verified) {
      review.passes?.clear()
      review.hasEvidence = false
      review.checks?.clear()
      review.observations?.clear()
      review.lastCheck = undefined
      review.repeatCheck = false
    }
  }
  if (review.substantive || !review.probed) review.probeRounds = 0
  else review.probeRounds = (review.probeRounds ?? 0) + 1
  review.probed = review.substantive = false
  if (review.advanced) {
    review.idle = 0
  } else if (review.stepTools) {
    review.idle = (review.idle ?? 0) + 1
  }
  review.advanced = false
}

export function checkClosing(review,clock) {
  const eligible = !clock?.risky && !clock?.readOnly && !clock?.streak && !review.lastBatch?.failed && !review.defects?.size && !review.failedCheck && !review.fineTune && !review.detailedVisual
  const document = review.document && review.target && review.revision?.rendered && /一致|无缺失/.test(review.revision.check)
  const visual = review.visual && review.layoutChecked && review.imagesSinceEdit
  const checked = review.hasChange && review.hasEvidence && (review.visual ? visual : review.passes?.size >= 2)
  return Boolean(eligible && (review.document ? document : checked))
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
  const batch = review.lastBatch
  if (batch?.success && batch.failed && !clock.risky) {
    const notice = hint('局部恢复',`上批 ${batch.success} 项执行成功、${batch.failed} 项异常。保留仍有效的结果，只定位失败项和受影响的依赖；不要整批重做。`)
    if (notice) return notice
  }
  if (review.fineTune || review.detailedVisual || clock.risky || clock.detailed) return ''
  const idle = review.idle ?? 0
  const limit = !clock.usage.missing && budgetOf(clock).value
  const reference = responseReference(clock)
  const complex = clock.largeWork || clock.strategy === '深入'
  const probing = review.probeRounds >= (complex ? 8 : switchAt)
  if (clock.implement && !review.closingActive && probing && (!complex || idle || review.stalled || clock.responses >= reference)) {
    const notice = hint('连续探查',`连续 ${review.probeRounds} 轮探查。依赖尚不明确就继续核实；只合并相互独立的同权限读取，定位后按阶段集中实施。`)
    if (notice) return notice
  }
  if (review.closingActive && idle && (idle >= warn || limit && clock.output - review.closingOutput >= limit * 0.2)) {
    if (idle >= switchAt) return hint('收尾复查','多轮操作没有新增证据。停止重复检查，只处理明确缺陷或未满足的必交项，如实列出未验证部分。')
    return hint('收尾停滞','收尾后未见新增证据。停止非必要复核；只补缺项，有真实问题则修复，否则交付并说明未验证项。')
  }
  if (reference && clock.responses >= reference && idle >= 2 && !clock.readOnly && !review.closingActive && !batch?.failed) {
    const notice = hint('响应复盘',`已响应 ${clock.responses} 次，近 ${idle} 轮未见新证据。对照必交项找出阻碍，能复用的不要重做，必要核验不能省略。`)
    if (notice) return notice
  }
  if (idle >= switchAt || idle >= 2 && limit && clock.output >= 1.5 * limit) {
    return hint('进展停滞',`连续 ${idle} 轮工具操作未见新成果。切换实现路径，避免重复生成辅助脚本，优先完成缺少的必交项。`)
  }
  if (idle >= warn) return hint('进展核对',`连续 ${idle} 轮未见新成果。复用已有结果，下一步直接解决阻碍或补齐验收证据。`)
  return ''
}

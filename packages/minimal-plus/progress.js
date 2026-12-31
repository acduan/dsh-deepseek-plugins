import { createHash } from 'node:crypto'
import { scriptOf } from './execution.js'
import { designRequest, documentRequest, visualRequest } from './protocol.js'
import { documentStep, isEdit, trackVisual, writesArtifact } from './workflow.js'
import { invalidateEvidence, observeEvidence } from './evidence.js'
import { inspectArtifact, trackRevision, observePreview } from './revisions.js'
import { renderEvent, verifierKey } from './dependencies.js'

const digest = value => createHash('sha256').update(value).digest('hex')
const verifier = /(?:^|[\s'"/\\_.-])(?:verify|validate|audit|check|preview|inspect|debug|render|compare|assert)(?:[_.-][\w.-]*)?\.(?:[cm]?js|ts|py|ps1|sh)\b/i
const helper = /(?:^|[\s'"/\\_.-])(?:decode|extract|dump|probe|peek|fetch|parse|unpack)(?:[_.-][\w.-]*)?\.(?:[cm]?js|ts|py|ps1|sh)\b/i
const defaults = [
  /\bjava(?:\.exe)?['"]?\s+(?:-ea|-enableassertions)\b/i,
  /\b(?:mvnw?|gradlew?|npm|pnpm|yarn|bun|dotnet|cargo|go|make)\b[^\n;|]*\b(?:build|test|package|verify|check|lint|typecheck)\b/i,
  /\b(?:pytest|jest|vitest|mocha|tox|nox|tsc|node --test|playwright test|build\.cmd)\b/i,
]
const preview = /--screenshot|--dump-dom|Page\.captureScreenshot|\b(?:get_pixmap|ExportAsFixedFormat|render_docx)\b/i
const browserLaunch = /\b(?:chrome|msedge|chromium|playwright|puppeteer|crashpad|devtools)\b|--headless/i
const browserDenied = /(?:crashpad|OpenProcess|CreateProcess|spawn|Failed to launch)[^\r\n]{0,200}(?:拒绝访问|access (?:is )?denied|EPERM|EACCES|0x5\b)/i
const unavailableTool = /\b(?:spawn|CreateProcess)\b[^\r\n]{0,120}\b(?:EPERM|EACCES|ENOENT)\b|\b(?:command not found|not recognized as (?:a|an) (?:name|command|internal)|ModuleNotFoundError)\b/i

const built = /\b(?:BUILD SUCCESS(?:FUL)?|built in \d+(?:\.\d+)?(?:ms|s)?|compiled successfully)\b/i
const tested = /\b(?:[1-9]\d* passed|Tests run: [1-9]\d*|body_(?:text_)?equal["']?\s*[:=]\s*true|required_checked[ :=]+[1-9]\d*\s+missing[ :=]+0)\b|^(?:#|ℹ) pass [1-9]/im
const defect = /AssertionError|\b[1-9]\d* failed\b|^(?:#|ℹ) fail [1-9]|\bmissing["']?\s*[:= ]\s*[1-9]|\b(?:body_(?:text_)?equal|open_ok|match|allmust)["']?\s*[:=]\s*false\b/im
const broken = /\b(?:Syntax|Attribute|Name|Type|Index|Value|Import|ModuleNotFound|FileNotFound|UnicodeEncode|Reference)Error:|renderer unavailable|command not found|not recognized as/i

export function createReview(turn) {
  return {turn, archives:new Map(), validations:0, idle:0, traces:new Map(), failures:new Map(), seen:new Map(),
    defects:new Set(), interruptions:new Map(), signals:new Set()}
}

export function setTask(review, request) {
  review.independent ||= /(?:多个|不同|独立|各自|[两二三四五六七八九十\d]+)(?:个|套|种)?(?:独立)?(?:版本|方案|主题|款式|版)|\b(?:separate|distinct|multiple|two|three|\d+) (?:versions|variants|themes)\b/i.test(request)
  review.deliberate ||= /精修|反复打磨|持续优化|迭代优化|逐版|iterate|polish repeatedly/i.test(request)
  review.document ||= documentRequest.test(request)
  review.visual ||= visualRequest.test(request) || designRequest.test(request)
  review.deliberate ||= /逐[张套页项个一]|每[张套页]都|精调|精细调整|反复|多轮|复测|重复(?:运行|测试|验证)|稳定性|持续监控|轮询|重新探测|重查环境|生产环境|生产库|批量删除|写回|数据迁移|不可逆|\b(?:retest|stress test|polling)\b/i.test(request)
}

export function verification(exec, patterns = defaults) {
  if (/^document_(render|convert)$/.test(exec.name)) return 'office'
  const command = scriptOf(exec).trim()
  if (!command) return
  const scriptCheck = /^(?:python3?|py|node|pwsh)\s+(?:-File\s+)?['"]?[\w./\\-]+\.(?:py|[cm]?js|ps1)['"]?(?:\s+[\w./\\-]+)*$/i.test(command) && verifier.test(command)
  if (!scriptCheck && !patterns.some(pattern => pattern.test(command))) return
  const {cwd,workdir,env} = exec.arguments
  return digest(JSON.stringify([exec.name,command,cwd,workdir,env]))
}

export function purpose(exec, script, edit) {
  const args = exec.arguments ?? {}
  const file = args.file_path ?? args.path ?? args.file ?? ''
  const source = script || String(file)
  const scriptTarget = source.match(/[\w./\\-]+\.(?:py|[cm]?js|ts|ps1|sh)\b/i)?.[0]
  const destination = edit && /\b(?:Set-Content|Add-Content|Out-File)\s+(?:-(?:LiteralPath|Path|FilePath)\s+)?(?:['"]([^'"\r\n]+)['"]|([^\s;|]+))/i.exec(script)
  const target = file || destination?.[1] || destination?.[2] || source.match(/(?:^|[\s'"(=])([^\s'"()]+\.(?:html?|pdf|docx|xlsx|pptx|csv|json|xml|sql|md|txt))(?=$|[\s'"),;])/i)?.[1]
  const render = /^(?:read_image|document_render|document_convert)$/.test(exec.name) || preview.test(script)
  const checking = verifier.test(source) || !edit && /\bZipFile\]::OpenRead\(|\bpandoc\b[^\r\n;]*\s(?:-t\s+|--to[= ])(?:plain|gfm|markdown|json)\b|\b(?:ZipFile|load_workbook)\(.{0,90}\).*\b(?:assert|testzip)\b/i.test(source)
  const extracting = !render && !checking && (helper.test(source) || /session\.v\d+\.jsonl|\bzstdDecompress|\bsession-output\.js\b/i.test(source))
  const test = !edit && defaults.some(pattern => pattern.test(script))
  const artifact = edit && !render && writesArtifact(script)
  const phase = artifact ? '生成' : extracting ? '准备' : render || checking || test ? '验证' : edit ? '生成' : /^(?:Remove-Item|rm)\s/i.test(script.trim()) ? '收尾' : '准备'
  const label = extracting ? '提取资料' : render ? '预览' : checking ? '内容核验' : test ? '构建或测试' : phase
  const goal = digest(JSON.stringify([args.cwd,args.workdir,args.env,edit ? '写入' : label,target || scriptTarget || exec.name]))
  return {phase,label:artifact ? phase : label,goal,checking,render,auxiliary:!artifact && (extracting || checking || render),scriptId:scriptTarget && digest(scriptTarget)}
}

function remember(map, key, value) {
  map.set(key,value)
  if (map.size > 64) map.delete(map.keys().next().value)
}

function changed(review, time) {
  review.firstEdit ??= time
  review.hasChange = true
  review.hasEvidence = review.verified = review.closingActive = false
  review.layoutChecked = review.previewCreated = review.checkingVisual = false
  review.imagesSinceEdit = 0
  review.revision = undefined
  review.failures.clear()
  review.goal = undefined
}

function failure(review, batch, key, type) {
  const previous = review.failures.get(key)
  const goal = {failures:previous?.type === type ? previous.failures + 1 : 1,type}
  remember(review.failures,key,goal)
  review.goal = goal
  batch.failed = true
  if (goal.failures >= 2) batch.problem = key
}

function repeatedTrace(review, output) {
  const tail = output.slice(-8192)
  const frame = [...tail.matchAll(/^\s*File "[^"\r\n]+", line \d+, in [^\r\n]+/gm)].at(-1)
  const error = /^\w+Error: [^\r\n]+/m.exec(tail)
  if (!frame || !error) return
  const signature = digest(frame[0].trim() + '\n' + error[0])
  const count = (review.traces.get(signature) ?? 0) + 1
  remember(review.traces,signature,count)
  if (count === 2) return {unpack:error[0].startsWith('ValueError: too many values to unpack')}
}

export function recordProgress(review, exec, output, error, validation, time, clock, changedFile, observed) {
  const scoped = review.environment && !exec.arguments?.cwd && !exec.arguments?.workdir
    ? {...exec,arguments:{...exec.arguments,cwd:review.environment}} : exec
  const script = scriptOf(exec)
  const event = renderEvent(review,scoped,script,observed)
  if (event.rendering || event.exportPdf) changedFile = undefined
  else if (event.live && event.primary) changedFile = event.primary
  const edit = Boolean(changedFile) || isEdit(exec,script)
  const task = purpose(exec,script,edit)
  const batch = review.batch ??= {}
  if (review.visual && (browserLaunch.test(script) || browserLaunch.test(output))) {
    if (browserDenied.test(output)) batch.browserDenied = true
    if (!error && /bytes written to file .*\.png|DevTools listening on ws:|\b[1-9]\d* passed\b/i.test(output)) batch.browserReady = true
  }
  const {description,...context} = exec.arguments ?? {}
  const verifier = verifierKey(event,script)
  const key = verifier ?? (validation && validation !== 'office' ? validation : digest(JSON.stringify([exec.name,context])))
  const businessCheck = /\b(?:assert\b|assertEquals\(|throw new (?:AssertionError|Error)\()/i.test(script) && /^\s*(?:business|data|row|amount) checks?[:= ]+\d+ passed\b/im.test(output)
  const domTest = /--dump-dom\b/.test(script) && /<body\b[^>]*\bdata-test=["'](pass|fail)\b/i.exec(output)?.[1]?.toLowerCase()
  const readback = /\bassert\s+readback\w*\s*==/.test(script) && (
    /"source_unchanged"\s*:\s*true/.test(output) && /"output_content"\s*:/.test(output) ||
    /^source_unchanged=true\s*$/im.test(output) && /^summary_rows=\d+\s*$/m.test(output) && /^net_total=-?\d+(?:\.\d+)?\s*$/m.test(output)
  )
  const asserted = /\bassert\s+/.test(script) && /^ALL CHECKS PASSED\b/im.test(output)
  const assertionRun = /^(?:java(?:\.exe)?\s+-(?:ea|enableassertions)\s+[\w.$-]+|node\s+--test(?:\s+[\w.\-/]+)*|(?:python3?\s+-m\s+)?pytest(?:\s+[\w.\-/]+)*)\s*$/i.test(script.trim())
  const check = task.phase === '验证' || Boolean(validation) || businessCheck || Boolean(domTest) || readback || asserted || assertionRun || Boolean(verifier)
  const artifact = inspectArtifact(scoped,script,output,edit,error ? undefined : review,changedFile)
  if (!artifact.target && event.primary && edit && !event.rendering && !event.exportPdf) {
    artifact.target = [...event.files].find(([,entry])=>entry.file === event.primary)?.[0]
  }
  if (event.exportPdf || event.rendering && !artifact.target) artifact.auxiliary = true
  if (event.source && !edit && !artifact.target) artifact.target = event.source
  artifact.stamp = event.files.get(artifact.target)?.after
  const mismatch = artifact.failed || domTest === 'fail' || (check || edit) && defect.test(output)
  const failed = error || mismatch
  if (check && failed && !mismatch && unavailableTool.test(output)) batch.unavailable = key
  const toolFault = task.checking && !mismatch && broken.test(output)
  const goal = toolFault || edit || task.render && task.scriptId ? task.goal : key
  const wrongReader = exec.name === 'read_image' && /unsupported|does not declare a supported/i.test(output)
  const auxiliary = task.scriptId && task.checking
  const interruption = auxiliary && !mismatch && /Unicode(?:Encode|Decode)Error|MethodNotFound|does not contain a method/i.test(output)
  const subject = script.match(/-PdfPath\s+(['"][^'"]+['"]|[^\s;|]+)/i)?.[1] ?? script.match(/\b[\w.-]+\.py['"]?[ \t]+(?!-)(['"][^'"]+['"]|[^\s;|>]+)/i)?.[1]
  const operation = auxiliary && digest(JSON.stringify([task.scriptId,context.cwd,context.workdir,context.env,subject]))
  review.purpose = task.label
  if (check || exec.name === 'execute_sql') review.firstCheck ??= time
  if (validation && validation !== 'office') review.validations++
  const saved = /^\s*(?:saved|created|written)[ :=]+[^\r\n]+\.(?:docx|xlsx|pptx|pdf|html?|svg|csv|json|md|txt)\b/im.test(output)
  if (!error && artifact.auxiliary) review.auxiliaryWrites = (review.auxiliaryWrites ?? 0) + 1
  const revision = !error && !artifact.auxiliary && (changedFile || saved || edit && (!task.auxiliary || artifact.target && artifact.checks.size)) && (!artifact.helper || Boolean(artifact.target))
  if (changedFile && revision) review.observedWrites = (review.observedWrites ?? 0) + 1
  invalidateEvidence(review,exec,script,revision || edit)
  if (revision) {
    changed(review,time)
    batch.advanced = true
  }
  if (!error) trackVisual(review,exec,script,output,time)
  const linked = review.document ? documentStep(review,exec,script,output,error) : undefined
  const checkedExecution = (assertionRun || verifier) && !/\b0 (?:tests|passed)|no tests/i.test(output)
  if (verifier && !failed && checkedExecution) review.defects.delete(verifier)
  const checked = domTest === 'pass' || readback || asserted || check && !edit && tested.test(output)
  trackRevision(review,artifact,revision,failed,checked || checkedExecution,time,clock)
  if (!failed) observePreview(review,scoped,script,output,artifact,revision,time,event)
  if (failed) {
    if (event.rendering && event.record && !mismatch && !domTest && !validation && !/AssertionError|\b[1-9]\d* failed\b/i.test(output)) {
      review.auxiliaryErrors = (review.auxiliaryErrors ?? 0) + 1
      review.interruptions.set(event.record,'预览待复验')
      batch.failed = true
      return {task,linked}
    }
    if (!mismatch && /spawn ENAMETOOLONG|0x800706BE|RPC server is unavailable|远程过程调用失败|being used by another process/i.test(output)) {
      review.auxiliaryErrors = (review.auxiliaryErrors ?? 0) + 1
      batch.failed = true
      if (/ENAMETOOLONG/.test(output)) batch.longCommand = true
      else batch.officeFault = review.document
      return {task,linked}
    }
    if (!mismatch && (/^(?:Error: )?交付守卫：/.test(output) || exec.name === 'read_image' && /not found|cannot read|no such file/i.test(output))) {
      review.auxiliaryErrors = (review.auxiliaryErrors ?? 0) + 1
      batch.failed = true
      if (wrongReader) batch.wrongReader = true
      return {task,linked}
    }
    if (/^(?:pwsh|powershell)$/i.test(exec.name) && /<<-?\s*['"]?\w+['"]?\s*\r?\n/.test(script)) batch.heredoc = true
    if (wrongReader) batch.wrongReader = true
    if (edit && /^(?:pwsh|powershell)$/i.test(exec.name) && /[“”„]/.test(script) && /^\s*\[exit code: 1\]\s*$/.test(output)) batch.quotes = true
    if (interruption) remember(review.interruptions,operation,'工具故障')
    if ((check || mismatch) && !(artifact.failed && artifact.target && !error && !defect.test(output)) && !wrongReader && !interruption) {
      review.defects.add(key)
      review.seen.clear()
    }
    review.closingActive = false
    const trace = repeatedTrace(review,output)
    failure(review,batch,goal,toolFault ? '核验降级' : edit ? '重复写入失败' : '重复失败')
    if (trace && !toolFault) batch.trace = key
    return {task,linked,repeatedUnpack:trace?.unpack}
  }
  review.failures.delete(key)
  if (edit || task.render) review.failures.delete(task.goal)
  if (auxiliary && /^(?:OK\s*$|RENDERED=.+\.png\s*$|VALIDATE_EXIT=0\s*$)/im.test(output)) {
    review.interruptions.delete(operation)
    review.hasEvidence = true
  }
  if (task.checking && !edit) review.failures.delete(task.goal)
  review.goal = undefined
  const verified = checked
  if (checkedExecution && !verified) {
    review.hasEvidence = true
    review.executionChecks = (review.executionChecks ?? 0) + 1
  }
  if (verified && review.firstArtifact != null) review.firstVerified ??= time
  const passed = verified || check && !edit && built.test(output)
  if (passed || task.render && !edit) review.defects.delete(key)
  if (passed) {
    batch.passed = true
    review.hasEvidence = true
    if (verified) review.verified = true
  }
  if (revision || edit) return {task,linked}
  const evidence = observeEvidence(review,exec,script,output,task,passed,key)
  if (!evidence) {
    batch.unknown = true
    return {task,linked}
  }
  if (!evidence.repeated) {
    batch.advanced = true
    review.closingActive = false
  } else {
    batch.repeated = true
    batch.duplicate = evidence.kind
  }
  return {task,linked}
}

const advice = {
  命令过长:'命令过长，进程未启动。先核实已有内容，复用简短生成器或按结构分段追加，不重复提交整份文件。',
  办公环境:'文档应用或文件占用异常。核实成品是否已经保存，优先用 python-docx 回读或制作，不重复试验 COM，不终止进程。',
  终端语法:'当前是 PowerShell，不能使用 Bash 的 << 写法。用 PowerShell Here-String 保存脚本内容，再通过管道交给 Python。',
  持续修订:'同一产物已多次修改并核验。先对照需求：修复明确缺陷、补齐必交项；若只剩可选润色且验收已满足，就交付。保留版本时优先复制后局部修改，不重写无关部分。',
  引号写入:'持久 PowerShell 外层双引号可能截断中文弯引号。先确认文件是否写入；用 [char]0x201C 和 [char]0x201D 构造原字符，Python 源码可用 \\u201c、\\u201d，勿删改正文或逐句试写。',
  读取类型:'文本文件用 Get-Content -Raw -Encoding UTF8 读取，read_image 仅用于受支持的图片。',
  核验环境受限:'核验命令遇到缺少工具或启动权限问题。先确认不是交付物本身缺少依赖；若是辅助工具受限，复用现有可行方法核对原验收项，不为辅助检查安装依赖或另建工程。未验证项如实说明。',
  预览权限受限:'浏览器启动被拒绝。不要反复更换启动参数、扩大权限或自建渲染器。复用已生成的文件，集中完成可行的结构、数据与交互逻辑检查，明确标注未实际渲染或点击的部分。若真实预览是必交项，说明阻碍，不得宣称验收通过。',
  核验降级:'核验工具自身反复报错。换用现成工具或独立回读，仍须覆盖原验收项；工具故障不代表交付物通过。',
  重复写入失败:'同一目标写入反复失败。先核对路径、权限及已有产物，修正原因后只重试必要部分。',
  重复失败:'同一操作反复失败。先定位根因，修复后复验或换用可行路径；不要跳过失败项。',
  重复探查:'同一探查未提供新信息。条件已具备就直接实施并核验结果；确有缺口时只补查会改变下一步的证据。',
  重复预览:'同版本重复调用相同预览。复用已看过的画面，只补缺少的页面、主题、尺寸或交互，修复后复验受影响项。预览本身不代表验收通过。',
  持续停滞:'多轮重复已有操作且未见新证据。先列清剩余缺口，条件足够就实施；已满足要求则交付，受阻项如实说明。',
  重复验证:'同条件验证重复成功。复用本版证据，集中核对未覆盖的必交项和风险。',
}

export function finishProgress(review, clock, enabled = true) {
  const batch = review.batch
  if (!batch || clock?.busy) return ''
  review.batch = undefined
  const stalled = !batch.advanced && !batch.unknown && (batch.failed || batch.repeated)
  review.idle = stalled ? review.idle + 1 : 0
  if (!enabled || clock?.end != null) return ''
  const problem = review.failures.get(batch.problem) ?? review.failures.get(batch.trace)
  const unavailable = batch.browserDenied && !batch.browserReady
  const blocked = batch.unavailable && !batch.passed && review.defects.has(batch.unavailable)
  const duplicate = stalled && !batch.failed && !review.deliberate && batch.duplicate
  const persistent = duplicate && !review.closingActive && review.idle >= 3 && review.signals.has(duplicate)
  const revisit = batch.revisit && !batch.failed && !review.deliberate && !review.defects.size && !review.interruptions.size && !clock?.streak && review.revision?.check !== '核对未通过'
  const shellHint = batch.longCommand ? '命令过长' : batch.officeFault ? '办公环境' : batch.heredoc ? '终端语法' : batch.quotes ? '引号写入' : batch.wrongReader ? '读取类型' : ''
  const label = shellHint || (unavailable ? '预览权限受限' : blocked ? '核验环境受限' : problem?.type ?? (persistent ? '持续停滞' : duplicate || revisit && '持续修订'))
  if (!label || review.signals.has(label)) return ''
  review.signals.add(label)
  if (clock) clock.signals = review.signals
  if (label === '核验降级' || unavailable || blocked) review.fallbacks = (review.fallbacks ?? 0) + 1
  if (unavailable || blocked || shellHint || review.interruptions.size || revisit) return advice[label]
  const evidence = review.document ? review.revision?.rendered && /一致|无缺失/.test(review.revision.check) : review.verified
  const ready = evidence && (!review.visual || review.layoutChecked && review.imagesSinceEdit)
  if (!problem && ready && !review.defects.size && !clock?.streak) {
    review.closingActive = true
    return advice[label] + '逐项确认全部达标即交付，不追加无关检查。'
  }
  return advice[label]
}

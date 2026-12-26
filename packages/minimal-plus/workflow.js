import path from 'node:path'
import { createHash } from 'node:crypto'
import { trackProbe } from './efficiency.js'

function identity(value) {
  const normalized = path.normalize(value)
  return createHash('sha256').update(process.platform === 'win32' ? normalized.toLowerCase() : normalized).digest('hex')
}

function localScript(folder, file) {
  const name = path.join(folder, file)
  if (path.isAbsolute(name) || /^(?:\.\.|\$)|[{}%]/.test(name)) return
  return identity(name)
}

function capabilities(source) {
  return {
    docx: /\b(?:from|import) docx\b/.test(source) && /\bDocument\(/.test(source),
    preview: /\b(?:fitz|pymupdf)\.open\(/.test(source) && /\.get_pixmap\(/.test(source),
    xlsx: /\bopenpyxl\b/.test(source) && /\bload_workbook\(/.test(source),
    pptx: /\bpptx\b/.test(source) && /\bPresentation\(/.test(source),
  }
}

function rememberScript(scripts, command, error) {
  const directory = /\b(?:const|let|var)\s+(\w+)\s*=\s*path\.join\(process\.cwd\(\),\s*['"]([^'"]+)['"]\)/.exec(command)
  const joined = /writeFile(?:Sync)?\(\s*path\.join\((\w+),\s*['"]([^'"]+\.py)['"]\)/.exec(command)
  const literal = /writeFile(?:Sync)?\(\s*['"]([^'"]+\.py)['"]/.exec(command)
  const reference = joined ?? literal
  if (!reference || (joined && joined[1] !== directory?.[1])) return
  const key = joined ? localScript(directory[2], joined[2]) : localScript('', literal[1])
  if (!key) return
  scripts.delete(key)
  if (error || (command.match(/\bwriteFile(?:Sync)?\(/g) ?? []).length !== 1) return
  const payload = command.slice(reference.index + reference[0].length).replace(/^\s*,\s*/, '')
  const identifier = /^(\w+)\s*[,)]/.exec(payload)?.[1]
  let source = payload
  if (identifier) {
    const binding = [...command.slice(0,reference.index).matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*`([^`]*)`/g)].find(match => match[1] === identifier)
    if (!binding) return
    source = binding[2]
  } else if (!/^['"`]/.test(payload)) return
  scripts.set(key, capabilities(source))
  if (scripts.size > 24) scripts.delete(scripts.keys().next().value)
}

function invokedScript(scripts, command) {
  const invoked = /(?:^|[;&\s])(?:\$python|python(?:3|\.exe)?|py)\s+['"]?([^\s;'"]+\.py)\b/i.exec(command)
  if (!invoked) return
  const prefix = command.slice(0,invoked.index)
  const push = /Push-Location\s+['"]?([^\s;'"]+)/i.exec(prefix)
  let folder = push?.[1] ?? ''
  if (folder.startsWith('$')) {
    const variable = /(\$\w+)\s*=\s*Join-Path\s+\(Get-Location\)\s+['"]([^'"]+)['"]/i.exec(prefix)
    if (variable?.[1] !== folder) return
    folder = variable[2]
  }
  return scripts.get(localScript(folder, invoked[1]))
}

function updateDocument(review, command, output, render) {
  const saved = /^\s*saved[ :]+['"]?([^\r\n]+?\.docx)['"]?(?:[ \t]+(?:size[ :=]+)?\d+)?[ \t]*\r?$/im.exec(output)
  if (saved) {
    const target = identity(saved[1])
    if (target !== review.target) review.rounds = 0
    review.target = target
    review.revision = {afterReminder:Boolean(review.reminded)}
  }
  const revision = review.revision ??= {}
  const mismatch = /["']?(?:body_(?:text_)?equal|open_ok|match|allmust)["']?\s*[:=]\s*false\b|\bmissing["']?[ :=]+[1-9]\d*/i.test(output)
  const verified = /["']?body_(?:text_)?equal["']?\s*[:=]\s*true\b/i.test(output)
  const checked = /\brequired_checked[ :=]+[1-9]\d*\s+missing[ :=]+0\b/i.test(output)
  if (!saved && !render && !verified && !checked && !mismatch) return
  const named = /['"]([^'"\r\n]+\.docx)['"]/i.exec(command)
  if (!saved && named && review.target && (path.dirname(named[1]) === '.' ? identity(named[1]) !== review.basename : identity(named[1]) !== review.target)) return
  if (saved) review.basename = identity(path.basename(saved[1]))
  if (mismatch || verified || checked) review.contentChecks = (review.contentChecks ?? 0) + 1
  if (mismatch) {
    review.rounds = 0
    revision.check = '核对未通过'
  } else if (verified || checked) {
    revision.check = verified ? '正文比对一致' : '必备项无缺失'
  }
  if (render) revision.rendered = true
  if (revision.afterReminder && revision.rendered && !revision.counted && revision.check !== '核对未通过') {
    review.rounds++
    revision.counted = true
  }
  review.stage = [revision.check ?? (review.target ? '已生成，待核对' : ''), revision.rendered ? '已调用预览' : ''].filter(Boolean).join('，')
}

function writeSignature(script) {
  const write = /\b(WriteAllText|WriteAllBytes|writeFile(?:Sync)?)\(\s*(?:['"]([^'"\r\n]+)['"]|(\$\w+))|\b(Set-Content|Out-File)\s+(?:-(?:LiteralPath|Path|FilePath)\s+)?['"]?([^'"\s;|]+)/i.exec(script)
  if (!write) return
  let target = write[2] ?? write[5]
  if (write[3]) {
    const assignments = script.slice(0,write.index).matchAll(/(\$\w+)\s*=\s*(?:Join-Path\s+(\$\w+|\(Get-Location\))\s+)?['"]([^'"\r\n]+)['"]/ig)
    const binding = [...assignments].reverse().find(match => match[1] === write[3])
    if (binding) target = `${binding[2] ?? ''}/${binding[3]}`
  }
  if (target) return identity(`${write[1] ?? write[4]}:${target}`)
}

export function trackExecution(review, exec, script, output, error, validation, time, task) {
  review.stepTools = (review.stepTools ?? 0) + 1
  const signature = script && writeSignature(script)
  if (signature) {
    review.writes ??= new Set()
    if (!error) review.writes.delete(signature)
    else if (review.writes.has(signature)) review.repeatWrite = true
    else if (review.writes.size < 24) review.writes.add(signature)
  }
  const edit = !task?.auxiliary && isEdit(exec, script, signature)
  if (task?.phase === '验证') review.firstCheck ??= time
  if (edit) {
    review.probes?.clear()
    review.stalled = false
    review.previewPaths?.clear()
    review.samePreview = false
    review.layoutChecked = false
    review.previewCreated = false
    review.imagesSinceEdit = 0
    review.checkingVisual = false
    review.failedScripts?.clear()
    review.repeatScript = false
    review.checks?.clear()
    review.lastCheck = undefined
    review.repeatCheck = false
    if (!error) review.firstEdit ??= time
  }
  if (!error && !edit && !validation) trackProbe(review, exec, script, output)
  if (review.visual && !error) {
    const dimensions = /--dump-dom\b/.test(script) && /"(?:html|body)"\s*:\s*\[\s*\d+(?:\s*,\s*-?\d+){3}\s*\]/.test(output)
    const layout = dimensions || (/\b(?:scrollWidth|clientWidth|getBoundingClientRect|cellOverflow|DESKTOP_LAYOUT|MOBILE_LAYOUT)\b/i.test(script) && /\b(?:scrollWidth|cellOverflow|DESKTOP_LAYOUT|MOBILE_LAYOUT)\b/i.test(output))
    if (layout) {
      review.layouts = (review.layouts ?? 0) + 1
      review.layoutChecked = true
    }
    if (/--screenshot\b|\.screenshot\s*\(|Page\.captureScreenshot/i.test(script)) {
      review.previewCreated = true
      review.previewPaths?.clear()
      review.samePreview = false
    }
    const image = exec.name === 'read_image' && (review.previewCreated || review.layoutChecked || review.firstEdit != null)
    if (image) {
      const file = exec.arguments?.file_path ?? exec.arguments?.path
      if (typeof file === 'string') {
        const paths = review.previewPaths ??= new Set()
        const key = identity(file)
        if (paths.has(key)) review.samePreview = true
        if (paths.size < 64) paths.add(key)
      }
      review.images = (review.images ?? 0) + 1
      review.imagesSinceEdit = (review.imagesSinceEdit ?? 0) + 1
    }
    if (layout || image) {
      review.firstCheck ??= time
      review.checkingVisual = true
    }
  }
  if (validation || exec.name === 'execute_sql' || /\b(?:ExportAsFixedFormat|validate_\w+\.py|verify_\w+\.py)\b/i.test(script)) review.firstCheck ??= time
  if (!validation || validation === 'office') return
  review.validations++
  review.checks ??= new Set()
  if (error) {
    review.checks.delete(validation)
    review.failedCheck = true
    review.lastCheck = undefined
    review.repeatCheck = false
    return
  }
  if (!/\bBUILD SUCCESS(?:FUL)?\b|\b[1-9]\d* passed\b|\bTests run: [1-9]|\bbuilt in \d|\bcompiled successfully\b|^# pass [1-9]/im.test(output)) return
  review.failedCheck = false
  if (review.checks.has(validation) || review.lastCheck === validation) review.repeatCheck = true
  if (review.checks.size < 32) review.checks.add(validation)
  review.lastCheck = validation
}

export function isEdit(exec, script, signature = script && writeSignature(script)) {
  return /^(?:write|edit|apply_patch|create_file|fs_write|str_replace)$/.test(exec.name) || signature || /\b(?:writeFile(?:Sync)?\(|write_(?:text|bytes)\(|Add-Content\b|Set-Content\b|Out-File\b|WriteAll(?:Text|Bytes|Lines)\()|(?:^|\s)>>?\s*['"]?[\w./\\-]+\.(?:java|js|ts|vue|sql|py|html?|css|svg|json|csv|md)\b/i.test(script)
}

export function phaseReport(review, clock) {
  if (!clock?.start) return ''
  const end = clock.end ?? Date.now()
  const closing = Math.min(review.closing?.start ?? end,end)
  const checking = Math.min(review.firstCheck ?? closing,closing)
  const editing = Math.min(review.firstEdit ?? checking,checking)
  const seconds = (from,to) => Math.max(0,Math.round((to-from)/1000))
  return `\n阶段估算：准备 ${seconds(clock.start,editing)} 秒，生成 ${seconds(editing,checking)} 秒，验证 ${seconds(checking,closing)} 秒，收尾 ${seconds(closing,end)} 秒。`
}

export function documentStep(review, exec, command, output, error) {
  const args = exec.arguments ?? {}
  if (args.cwd || args.workdir || args.background) return
  review.scripts ??= new Map()
  const writing = /\bwriteFile(?:Sync)?\(/.test(command)
  const running = /\b(?:spawnSync|execFileSync|execSync|spawn|execFile)\(/.test(command)
  if (writing && /\.py\b/.test(command)) rememberScript(review.scripts, command, error)
  if (writing && !running) return {writeOnly:true}
  if (error) {
    review.rounds = 0
    return
  }
  const linked = review.scripts.size && /\.py\b/.test(command) ? invokedScript(review.scripts, command) : undefined
  const render = exec.name === 'document_render' || linked?.preview || /\b(?:get_pixmap|render_docx|ExportAsFixedFormat)\b/i.test(command)
  if (render) review.renders++
  updateDocument(review, command, output, render)
  return linked
}

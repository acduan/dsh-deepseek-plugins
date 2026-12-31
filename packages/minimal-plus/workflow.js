import path from 'node:path'
import { createHash } from 'node:crypto'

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
    review.target = identity(saved[1])
    review.revision = {}
  }
  const revision = review.revision ??= {}
  const mismatch = /["']?(?:body_(?:text_)?equal|open_ok|match|allmust)["']?\s*[:=]\s*false\b|\bmissing["']?[ :=]+[1-9]\d*/i.test(output)
  const verified = /["']?body_(?:text_)?equal["']?\s*[:=]\s*true\b/i.test(output)
  const checked = /\brequired_checked[ :=]+[1-9]\d*\s+missing[ :=]+0\b/i.test(output)
  if (!saved && !render && !verified && !checked && !mismatch) return
  const named = /['"]([^'"\r\n]+\.docx)['"]/i.exec(command)
  if (!saved && named && review.target && (path.dirname(named[1]) === '.' ? identity(named[1]) !== review.basename : identity(named[1]) !== review.target)) return
  if (saved) review.basename = identity(path.basename(saved[1]))
  if (mismatch) {
    revision.check = '核对未通过'
  } else if (verified || checked) {
    revision.check = verified ? '正文比对一致' : '必备项无缺失'
  }
  if (render) revision.rendered = true
}

export function trackVisual(review, exec, script, output, time) {
  if (review.visual) {
    const dimensions = /--dump-dom\b/.test(script) && /"(?:html|body)"\s*:\s*\[\s*\d+(?:\s*,\s*-?\d+){3}\s*\]/.test(output)
    const layout = dimensions || (/\b(?:scrollWidth|clientWidth|getBoundingClientRect|cellOverflow|DESKTOP_LAYOUT|MOBILE_LAYOUT)\b/i.test(script) && /\b(?:scrollWidth|cellOverflow|DESKTOP_LAYOUT|MOBILE_LAYOUT)\b/i.test(output))
    if (layout) {
      review.layouts = (review.layouts ?? 0) + 1
      review.layoutChecked = true
    }
    if (/--screenshot\b|\.screenshot\s*\(|Page\.captureScreenshot/i.test(script)) {
      review.previewCreated = true
      review.previewVersion = (review.previewVersion ?? 0) + 1
      review.imagesSinceEdit = 0
    }
    const image = exec.name === 'read_image' && (review.previewCreated || review.layoutChecked || review.firstEdit != null)
    if (image) {
      review.images = (review.images ?? 0) + 1
      review.imagesSinceEdit = (review.imagesSinceEdit ?? 0) + 1
    }
    if (layout || image) {
      review.firstCheck ??= time
      review.checkingVisual = true
    }
  }
}

export function writesArtifact(script) {
  if (!script) return false
  if (/\.(?:SaveAs2?|ExportAsFixedFormat)\s*\(/i.test(script)) return true
  const writes = /(?:^|;\s*)(?:[\w.]+\.(?:save|to_csv|to_excel|savefig)\s*\(\s*([^,\r\n)]+)|(?:[\w.]+|Path\([^)]+\))\.write_(?:bytes|text)\s*\(|(?:with\s+)?open\([^,\n]+,\s*(?:mode\s*=\s*)?['"][wax][bt+]*['"])/gm
  for (const match of script.matchAll(writes)) {
    const target = match[1]?.trim()
    if (!target || /^['"][^'"]+['"]$/.test(target)) return true
    if (/^\w+$/.test(target) && !new RegExp(`\\b${target}\\s*=\\s*(?:io\\.)?(?:BytesIO|StringIO)\\(`).test(script)) return true
  }
  return false
}

export function isEdit(exec, script) {
  if (writesArtifact(script)) return true
  return /^(?:write|edit|apply_patch|create_file|fs_write|str_replace)$/.test(exec.name) || /\b(?:writeFile(?:Sync)?\(|Add-Content\b|Set-Content\b|Out-File\b|WriteAll(?:Text|Bytes)\()|(?:^|\s)>>?\s*['"]?[\w./\\-]+\.(?:java|js|ts|vue|sql|py|html?)\b/i.test(script)
}

export function documentStep(review, exec, command, output, error) {
  const args = exec.arguments ?? {}
  if (args.cwd || args.workdir || args.background) return
  review.scripts ??= new Map()
  const writing = /\bwriteFile(?:Sync)?\(/.test(command)
  const running = /\b(?:spawnSync|execFileSync|execSync|spawn|execFile)\(/.test(command)
  if (writing && /\.py\b/.test(command)) rememberScript(review.scripts, command, error)
  if (writing && !running) return {writeOnly:true}
  if (error) return
  const linked = review.scripts.size && /\.py\b/.test(command) ? invokedScript(review.scripts, command) : undefined
  const render = exec.name === 'document_render' || linked?.preview || /\b(?:get_pixmap|render_docx|ExportAsFixedFormat)\b/i.test(command)
  updateDocument(review, command, output, render)
  return linked
}

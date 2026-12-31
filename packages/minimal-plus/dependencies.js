import path from 'node:path'
import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { within } from './policy.js'

export function fileKey(file) {
  const normalized = path.normalize(file)
  return createHash('sha256').update(process.platform === 'win32' ? normalized.toLowerCase() : normalized).digest('hex')
}

export function dependencies(exec,script,root) {
  const args = exec.arguments ?? {}
  const cwd = args.workdir ?? args.cwd ?? '.'
  const folder = typeof cwd === 'string' ? path.resolve(root ?? '.',cwd) : null
  const files = new Map()
  const add = value => {
    if (!folder || typeof value !== 'string' || files.size >= 32 || /^https?:/i.test(value)) return
    const file = value.replace(/^file:\/\/\/?(?=[a-z]:)/i,'').replace(/[?#].*$/,'')
    if (!file || /[$*`<>|\r\n]/.test(file) || !/\.(?:svg|html?|docx|xlsx|pptx|pdf|png|jpe?g|webp|java|js|ts|csv|json|py|md)$/i.test(file)) return
    const absolute = path.resolve(folder,file)
    const relative = path.relative(root ?? folder,absolute)
    if (path.isAbsolute(relative) || relative.startsWith('..')) return
    files.set(fileKey(absolute),{file:absolute,ext:path.extname(file).toLowerCase()})
  }
  add(args.file_path ?? args.path ?? args.file)
  const vars = new Map()
  for (const match of script.matchAll(/\$(\w+)\s*=\s*['"]([^'"$`\r\n]+)['"]/g)) vars.set(match[1].toLowerCase(),match[2])
  for (const match of script.matchAll(/Join-Path\s+(?:-Path\s+)?(?:\(Get-Location\)(?:\.Path)?|\$(\w+))\s+(?:-ChildPath\s+)?['"]([^'"$`\r\n]+)['"]/gi)) {
    const parent = match[1] ? vars.get(match[1].toLowerCase()) : '.'
    if (parent) add(path.join(parent,match[2]))
    if (parent && /\bpdftoppm\b/i.test(script) && !path.extname(match[2])) {
      for (let page=1;page<=16;page++) add(path.join(parent,`${match[2]}-${page}.png`))
    }
  }
  for (const match of script.matchAll(/['"]([^'"\r\n]{1,260}?)['"]|(?:^|[\s=])([\w.\-/\\]+\.(?:html?|svg|png|pdf|csv|java|json))(?=[\s;)]|$)/gi)) add(match[1] ?? match[2])
  return files
}

export function fingerprint(root,file) {
  try {
    if (!root || !within(root,file)) return
    const info = statSync(file,{bigint:true,throwIfNoEntry:false})
    if (info?.isFile() && info.size > 0n) return `${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
  } catch {}
}

export function watchDependencies(exec,script,root) {
  const files = dependencies(exec,script,root)
  for (const entry of files.values()) entry.before = fingerprint(root,entry.file)
  return () => {
    for (const entry of files.values()) {
      entry.after = fingerprint(root,entry.file)
      entry.changed = Boolean(entry.after && entry.after !== entry.before)
    }
    return files
  }
}

const image = /^\.(?:png|jpe?g|webp)$/
const office = /^\.(?:docx|xlsx|pptx)$/

export function renderEvent(review,exec,script,observed) {
  const files = observed || dependencies(exec,script,review.environment)
  const records = review.artifacts ?? new Map()
  const sources = [...files].filter(([key,entry]) => !image.test(entry.ext) && (records.has(key) || review.derived?.has(key)))
  const originals = sources.filter(([,entry])=>office.test(entry.ext))
  if (originals.length===1 && /SaveAs2?\(|ExportAsFixedFormat/i.test(script)) sources.splice(0,sources.length,...originals)
  const unique = sources.length === 1 && sources[0]
  const source = unique && unique[0]
  const via = source && review.derived?.get(source)
  const record = via ? via.record : records.get(source)
  const outputs = [...files].filter(([,entry]) => !observed || entry.changed)
  const screenshots = outputs.filter(([,entry]) => image.test(entry.ext))
  const pdf = outputs.filter(([,entry]) => entry.ext === '.pdf')
  const exportPdf = /SaveAs2?\(|ExportAsFixedFormat|--convert-to\s+pdf/i.test(script) && [...files.values()].some(entry => office.test(entry.ext))
  const rendering = /--screenshot|\.screenshot\(|captureScreenshot|pdftoppm|render-pdf\.ps1|get_pixmap\(/i.test(script)
  const writes = outputs.filter(([,entry])=>!image.test(entry.ext) && entry.ext!=='.pdf')
  const products = writes.filter(([,entry])=>entry.ext!=='.py')
  const primary = products.length===1 && (observed || /\b(?:Set-Content|Add-Content|WriteAllText|WriteAllBytes)\b/i.test(script)) ? products[0][1].file : undefined
  return {files,source,record,via,screenshots,pdf,exportPdf,rendering,primary,live:Boolean(observed),grouped:Boolean(observed && /\bpdftoppm\b/i.test(script))}
}

export function verifierKey(event,script) {
  const invocation = script.trim().split(/\r?\n/).at(-1)
  if (!/^(?:&\s+)?(?:\$py(?:thon)?|python3?|py)\s+/i.test(invocation)) return
  const checker = invocation.match(/\b((?:verify|validate|check)[\w.-]*\.py)\b/i)?.[1]
  if (!checker) return
  const inputs = [...event.files].filter(([,entry])=>office.test(entry.ext) || /\.(csv|json)$/.test(entry.ext))
  const scripts = [...event.files].filter(([,entry])=>path.basename(entry.file)===checker).sort((left,right)=>right[1].file.length-left[1].file.length)
  if (inputs.length!==1 || !scripts.length) return
  const [key,entry] = scripts[0]
  if (event.live && !entry.after) return
  return `verify:${key}:${entry.after ?? 'static'}:${inputs[0][0]}`
}

export function linkPreview(review,event,exec) {
  const {files,source,record,via,screenshots,pdf,exportPdf,rendering,live} = event
  const derived = review.derived ??= new Map()
  const valid = link => review.artifacts?.get(link.source) === link.record && (!link.inputs || link.inputs.every(([file,stamp]) => fingerprint(review.environment,file) === stamp))
  for (const [key,entry] of files) if (entry.changed) derived.delete(key)
  if (record && (exportPdf || rendering)) {
    if (via && !valid(via)) return
    const input = files.get(source)
    if (live && (!input.after || input.changed || !via && record.stamp && record.stamp !== input.after)) return
    const inputs = live ? [...(via?.inputs ?? []),[input.file,input.after]] : null
    const targets = exportPdf && !rendering ? pdf : screenshots
    const grouped = event.grouped
    const group = {record,source:via?.source ?? source,inputs,remaining:new Set(grouped ? targets.map(([key]) => key) : [])}
    for (const [key,entry] of targets) {
      derived.set(key,{...group,remaining:grouped ? group.remaining : new Set([key]),stamp:entry.after})
      if (derived.size > 128) derived.delete(derived.keys().next().value)
    }
  }
  if (exec.name !== 'read_image') return
  const args = exec.arguments ?? {}
  const name = args.file_path ?? args.path
  if (typeof name !== 'string') return
  const key = [...files.keys()][0]
  const link = derived.get(key)
  if (!image.test(files.get(key)?.ext ?? '') || !link || !valid(link) || live && link.stamp !== files.get(key)?.after) return
  if (!link.remaining.delete(key) || link.remaining.size) return
  if (link.record.evidence.has('预览')) return
  return link.record
}

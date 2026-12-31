import path from 'node:path'
import { createHash } from 'node:crypto'
import { artifactPaths } from './artifact-paths.js'
import { statSync } from 'node:fs'
import { within } from './policy.js'
import { linkPreview } from './dependencies.js'

export function watchWrites(exec,script,root) {
  const args = exec.arguments ?? {}
  if (!root || typeof (args.workdir ?? args.cwd ?? '.') !== 'string') return
  const folder = path.resolve(root,args.workdir ?? args.cwd ?? '.')
  const files = artifactPaths(script).writes
  const direct = args.file_path ?? args.path
  if (typeof direct === 'string') files.add(direct)
  for (const match of script.matchAll(/['"]([^'"\r\n$*?`<>|]{1,240}\.(?:svg|docx|xlsx|pptx|html?|csv|json|pdf|md))['"]/gi)) files.add(match[1])
  const pending = new Map()
  const state = file => {
    try {
      if (!within(root,file)) return
      const info = statSync(file,{bigint:true,throwIfNoEntry:false})
      if (info?.isFile()) return `${info.size}:${info.mtimeNs}`
    } catch {}
  }
  for (const file of [...files].slice(0,16)) {
    const absolute = path.resolve(folder,file)
    const relative = path.relative(root,absolute)
    if (!relative || path.isAbsolute(relative) || relative.startsWith('..')) continue
    pending.set(absolute,state(absolute))
  }
  return () => {
    const changes = []
    for (const [file,before] of pending) {
      const after = state(file)
      if (after && after !== before) changes.push(path.relative(folder,file))
    }
    const primary = changes.filter(file => !/\.(?:ps1|py|cmd|sh)$/i.test(file))
    return primary.length === 1 ? primary[0] : changes.length === 1 ? changes[0] : undefined
  }
}

function normalized(exec,file) {
  const folder = exec.arguments?.workdir ?? exec.arguments?.cwd ?? '.'
  if (typeof folder !== 'string') return
  const target = path.isAbsolute(file) ? path.normalize(file) : path.join(folder,file)
  return process.platform === 'win32' ? target.toLowerCase() : target
}

function targetOf(exec,script,editing,paths,output) {
  const args = exec.arguments ?? {}
  const files = new Set()
  const add = file => {
    if (typeof file !== 'string' || !file || /[$*?`\r\n]/.test(file)) return
    const target = normalized(exec,file)
    if (target) files.add(target)
  }
  if (editing) {
    add(args.file_path ?? args.path ?? args.file ?? args.filename)
    for (const match of String(args.input ?? args.patch ?? '').matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) add(match[1])
    for (const match of script.matchAll(/\b(?:Set-Content|Out-File)\s+(?:-(?:LiteralPath|Path|FilePath)\s+)?(?:['"]([^'"\n]+)['"]|([^\s;|]+))|\bwriteFile(?:Sync)?\(\s*['"]([^'"\n]+)['"]/gi)) {
      const value = match[1] ?? match[2] ?? match[3]
      if (!/^[-(]/.test(value)) add(value)
    }
    if (paths.helper && /\.save\(|\.write_text\(|\.write_bytes\(|\bpython(?:3|\.exe)?\b.*\.py['"]\)/i.test(script)) {
      for (const match of output.matchAll(/^((?:[a-z]:[\\/]|\/)[^\r\n]+\.(?:docx|xlsx|pptx|csv|pdf|html?|svg|json))\r?$/gim)) add(match[1])
    }
    if (!files.size) for (const file of paths.writes) if (file !== paths.helper) add(file)
  }
  if (!editing) {
    for (const file of paths.reads) add(file)
    for (const match of script.matchAll(/(?:\b(?:Path|Document|open|readFileSync)\(\s*|\b(?:Get-Content|Resolve-Path)\s+(?:-(?:Raw|Path|LiteralPath)\s+)*)['"]([^'"\n]+)['"]/gi)) add(match[1])
  }
  if (files.size !== 1) return
  return [...files][0]
}

const identity = file => createHash('sha256').update(file).digest('hex')

export function inspectArtifact(exec,script,output,editing,review,changedFile) {
  const paths = artifactPaths(script)
  const saved = /^(?:patched\d*\s+)?saved:?\s+([^\r\n]+?\.(?:docx|xlsx|pptx|csv|json|html?|svg))\s+(?:bytes:\s*)?[1-9]\d*\s*$/im.exec(output)
  const previewExport = /\.(?:SaveAs2?|ExportAsFixedFormat)\s*\(/i.test(script) && /\bpreview\d*\.pdf\b/i.test(script) && /\.docx\b/i.test(script)
  const helperWrite = !saved && review?.document && /(?:^|[\\/])_(?:(?:build|check|patch)\w*\.py|\w*(?:build|work)[\\/][^\\/]+\.py)$/i.test([...paths.writes][0] ?? '')
  const auxiliary = previewExport || helperWrite && paths.writes.size === 1
  const reads = new Set([...paths.reads].map(source => normalized(exec,source)).filter(Boolean))
  const file = auxiliary ? undefined : saved ? normalized(exec,saved[1]) : changedFile ? normalized(exec,changedFile) : targetOf(exec,script,editing,paths,output)
  let target = file && identity(file)
  if (file && review && !review.independent) {
    const aliases = review.aliases ??= new Map()
    const stem = file.replace(/[-_.]v\d+(?=\.[^.]+$)/i,'')
    const prior = aliases.get(identity(stem))
    const fromPrior = prior && [...reads].some(source => identity(source) === prior.file)
    if (editing && prior && (fromPrior || prior.file === target || stem !== file && prior.checked && /\bbytes[=: ]+\d+/i.test(output))) target = prior.target
    if (editing) {
      aliases.set(identity(stem),{file:identity(file),target,checked:/\broot=\w+|parse:\s*ok/i.test(output)})
      if (aliases.size > 64) aliases.delete(aliases.keys().next().value)
    }
  }
  const checks = new Map()
  const reports = /\b(duplicates|duplicate ids|unresolved(?: refs)?|externalRefs|placeholders|broken links|missing fields|schema errors|console errors|overflow elements|forbidden elements)\s*[:=]\s*(\[[^\r\n\]]*\]|\d+)(?=\s|\||$)/gi
  for (const match of output.matchAll(reports)) {
    const name = match[1].toLowerCase().replace('unresolved refs','unresolved').replace('duplicates','duplicate ids')
    checks.set(name,checks.get(name) !== false && /^(?:0|\[\s*\])$/.test(match[2]))
  }
  for (const match of output.matchAll(/^\s*((?:xml|json|html|csv) parse|schema check|content check|validation|layout check|image decode)\s*[:=]\s*(ok|passed|failed|error)\s*$/gim)) {
    const name = match[1].toLowerCase()
    checks.set(name,checks.get(name) !== false && /^(ok|passed)$/i.test(match[2]))
  }
  const write = [...script.matchAll(/\b(?:Set-Content|Out-File|writeFileSync|WriteAllText|WriteAllBytes|write_text|write_bytes|save)\b/gi)].at(-1)
  const tail = write ? script.slice(write.index+write[0].length) : ''
  const reported = file && output.toLowerCase().includes(path.basename(file).toLowerCase()) && /\bbytes=[1-9]\d*/i.test(output)
  if (reported && /JSON\.parse\(\s*fs\.readFileSync\([\s\S]*?(?:throw new Error\(|assert\.)/.test(tail)) checks.set('json parse',true)
  if (reported && /\broot=\w+/i.test(output) && /\[xml\]|DocumentElement/i.test(script)) checks.set('xml root',true)
  const after = !editing || file && (/\b(?:Get-Content|read_text|read_bytes|readFileSync|Document|open|parse|load_workbook)\b/i.test(tail) && targetOf(exec,tail,false,artifactPaths(tail),output) === file || reads.has(file) && /ReadAllText|readFileSync|Get-Content/i.test(tail) || reported && /DocumentElement|\[xml\]/i.test(tail))
  const append = /\b(?:Add-Content|AppendAllText|appendFileSync)\b/i.test(script)
  return {target,checks,after,append,auxiliary,helper:paths.helper,failed:[...checks.values()].includes(false)}
}

export function observePreview(review,exec,script,output,artifact,revision,time,event) {
  if (revision) {
    review.pendingPreview = undefined
    review.exportedPdf = undefined
  }
  if (!review.visual && !review.document) return
  const linked = linkPreview(review,event,exec)
  if (linked) {
    review.pendingPreview = undefined
    markChecked(review,linked,time,'预览')
    return
  }
  if (event.live && event.rendering && !/render-pdf\.ps1/i.test(script)) {
    review.pendingPreview = undefined
    return
  }
  if (artifact.auxiliary && /\.pdf\b/i.test(output) && !/EXPORT_ERROR|PDF_MISSING/i.test(output)) {
    const doc = /['"]([^'"\r\n]+\.docx)['"]/i.exec(script)?.[1]
    const pdf = /((?:[a-z]:[\\/]|\/)[^\r\n]*?\.pdf)\s+[1-9]\d*/i.exec(output)?.[1]
    const record = doc && review.artifacts?.get(identity(normalized(exec,doc)))
    if (record && pdf) review.exportedPdf = {key:identity(normalized(exec,pdf)),record}
  }
  const sourcePdf = /-PdfPath\s+['"]([^'"]+\.pdf)['"]/i.exec(script)?.[1]
  if (sourcePdf && review.exportedPdf?.key === identity(normalized(exec,sourcePdf))) {
    const pages = [...output.matchAll(/^RENDERED=(.+?\.png)\s*$/gim)].map(match=>identity(normalized(exec,match[1])))
    if (pages.length) review.pendingPreview = {images:new Set(pages),record:review.exportedPdf.record}
  }
  if (/--screenshot\b|Page\.captureScreenshot|\.screenshot\(/i.test(script)) {
    review.pendingPreview = undefined
    const image = /bytes written to file (.+?\.png)\s*$/im.exec(output)?.[1]
    const record = review.artifacts?.get(artifact.target)
    const source = image && normalized(exec,image)
    if (source && record) review.pendingPreview = {images:new Set([identity(source)]),record}
  }
  if (exec.name !== 'read_image' || !review.pendingPreview) return
  const args = exec.arguments ?? {}
  const file = typeof (args.file_path ?? args.path) === 'string' && normalized(exec,args.file_path ?? args.path)
  if (!file || !review.pendingPreview.images.delete(identity(file)) || review.pendingPreview.images.size) return
  const {record} = review.pendingPreview
  review.pendingPreview = undefined
  markChecked(review,record,time,'预览')
}

function markChecked(review,record,time,kind) {
  if (kind === '预览') review.interruptions.delete(record)
  record.checked = true
  record.evidence.add(kind)
  review.firstVerified ??= time
  if (kind === '预览') review.previewChecks = (review.previewChecks ?? 0) + 1
  if (record.issues.size || review.defects.size || review.interruptions.size) return
  record.state = record.cycles ? '修订已核对' : '初版已核对'
  review.firstCandidate ??= time
  if (record.cycles >= 2) review.batch.revisit = true
}

export function trackRevision(review,artifact,revision,failed,passed,time,clock) {
  const {target,checks,after} = artifact
  if (target) {
    for (const [name,ok] of checks) {
      const key = `${target}:${name}`
      if (!ok) review.defects.add(key)
      else if (!failed && after) review.defects.delete(key)
    }
  }
  if (failed) {
    const existing = review.artifacts?.get(target)
    if (existing && artifact.failed) {
      for (const [name,ok] of checks) if (!ok) existing.issues.add(name)
      existing.state = '需修复'
    }
    return
  }
  if (revision) {
    const counter = target ? 'trackedWrites' : 'unknownWrites'
    review[counter] = (review[counter] ?? 0) + 1
  }
  const records = review.artifacts ??= new Map()
  if (revision && target) {
    const previous = records.get(target)
    if (previous) review.interruptions.delete(previous)
    const cycles = previous ? previous.cycles + Number(previous.checked) : 0
    const issues = previous?.issues ?? new Set()
    const state = issues.size || review.defects.size ? '必要修复' : cycles ? '复核修订必要性' : '持续制作'
    records.set(target,{cycles,checked:false,issues,state,evidence:new Set(),stamp:artifact.stamp})
    if (state === '必要修复') review.repairs = (review.repairs ?? 0) + 1
    if (state === '复核修订必要性') review.refinements = (review.refinements ?? 0) + 1
    if (records.size > 64) records.delete(records.keys().next().value)
    const continuing = artifact.append && previous && !previous.checked
    if (previous && !continuing) review.revisions = (review.revisions ?? 0) + 1
    if (continuing) review.fragments = (review.fragments ?? 0) + 1
    review.firstArtifact ??= time
    if (clock && clock.attributedResponse !== clock.responses) {
      clock.attributedResponse = clock.responses
      const field = previous && !continuing ? 'revisionTokens' : 'initialTokens'
      clock[field] = (clock[field] ?? 0) + (clock.lastTokens ?? 0)
    }
  }
  const evidence = target && after && checks.size > 0
  if (evidence) {
    if (review.firstArtifact != null) review.firstVerified ??= time
    review.hasEvidence = true
    review.evidenceCount = (review.evidenceCount ?? 0) + 1
  }
  if (!evidence && !passed) return
  const record = records.get(target ?? (!revision && records.size === 1 ? records.keys().next().value : undefined))
  if (!record) return
  for (const [name,ok] of checks) if (ok && after) record.issues.delete(name)
  markChecked(review,record,time,passed ? '测试' : '结构')
}

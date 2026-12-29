import { createHash } from 'node:crypto'
import path from 'node:path'

const digest = value => createHash('sha256').update(value).digest('hex')
const probe = /^(?:ls|pwd|dir|Get-Location|Get-ChildItem|Get-Content|Get-Item|Test-Path|rg|cat|head|tail|git\s+(?:status|diff))\b/i
const environmentProbe = /^(?:(?:Get-Command|where(?:\.exe)?|which|command -v)\s+[\w.-]+|[\w.-]+\s+(?:--version|-version|-v))$/i
const fullRead = /^(?:Get-Content|cat)\s+(?:-Raw\s+)?(?:-LiteralPath\s+|-Path\s+)?(?:'([^']+)'|"([^"]+)"|([^\s'"]+))$/i
const conditionsChanged = /(?:^|[;|&\r\n])\s*(?:(?:cd|chdir|Set-Location|Push-Location|Pop-Location|nvm use|conda activate|(?:npm|pnpm|yarn|pip) (?:install|ci))(?:\s|$)|(?:export\s+|\$env:)\w+\s*=)/i

function targetOf(file, args) {
  if (typeof file !== 'string' || !file || /^-|[*?\[\]$`]/.test(file)) return
  const folder = args.workdir ?? args.cwd ?? '.'
  if (typeof folder !== 'string') return
  const normalized = path.isAbsolute(file) ? path.normalize(file) : path.join(folder,file)
  return digest(process.platform === 'win32' ? normalized.toLowerCase() : normalized)
}

export function invalidateEvidence(review, exec, script, changed) {
  if (conditionsChanged.test(script)) {
    review.seen.clear()
    return
  }
  if (!changed) return
  const args = exec.arguments ?? {}
  const target = /^(?:write|edit|create_file|fs_write|str_replace)$/.test(exec.name) && targetOf(args.file_path ?? args.path ?? args.file,args)
  for (const [identity,entry] of review.seen) {
    if (!target || !entry.target || entry.target === target) review.seen.delete(identity)
  }
}

function probeScope(exec, command) {
  const args = exec.arguments ?? {}
  if (!command && /^(?:read|read_file|list_files)$/.test(exec.name)) {
    const {description,file_path,path:filename,file,...context} = args
    const target = exec.name !== 'list_files' && targetOf(file_path ?? filename ?? file,args)
    return {scope:[exec.name,target || file_path || filename || file,context],target}
  }
  if (/[;|&<>`$\r\n]/.test(command) || !probe.test(command) && !environmentProbe.test(command)) return
  const match = fullRead.exec(command)
  const target = match && targetOf(match[1] ?? match[2] ?? match[3],args)
  const normalized = target ? 'file' : command.replace(/^(?:Get-Location|pwd)$/i,'pwd')
    .replace(/^(node|npm|git|python3?)\s+(?:-v|--version)$/,'$1 --version')
  const {command:ignoredCommand,cmd,description,...context} = args
  return {scope:[exec.name,normalized,target,context],target}
}

export function observeEvidence(review, exec, script, output, task, passed, key) {
  const command = script.trim()
  const read = !passed && !task.render && !task.checking && probeScope(exec,command)
  const kind = passed ? '重复验证' : task.render ? '重复预览' : read ? '重复探查' : undefined
  if (!kind) return
  let scope = read?.scope ?? key
  let result = output
  if (passed && /^(?:npm (?:run )?test|node --test)(?:\s|$)/.test(command) && !/[;|&<>`$\r\n]/.test(command)) {
    const {cwd,workdir,env} = exec.arguments
    scope = [exec.name,command.replace(/^npm run test(?=\s|$)/,'npm test'),cwd,workdir,env]
    result = output.replace(/^(\s*(?:# |ℹ )?duration_ms[: ]+)\d+(?:\.\d+)?\s*$/gm,'$1')
      .replace(/^(✔ .+) \(\d+(?:\.\d+)?ms\)$/gm,'$1')
  }
  const identity = digest(JSON.stringify([kind,scope]))
  const fingerprint = digest(JSON.stringify([result,task.render && review.previewVersion]))
  const repeated = review.seen.get(identity)?.fingerprint === fingerprint
  review.seen.set(identity,{target:read?.target,fingerprint})
  if (review.seen.size > 64) review.seen.delete(review.seen.keys().next().value)
  return {kind,repeated}
}

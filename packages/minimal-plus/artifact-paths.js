import path from 'node:path'
import { pythonPaths, pythonWrites } from './python-paths.js'

export function artifactPaths(script) {
  const bindings = new Map()
  const writes = new Set()
  const reads = new Set()
  const outer = script.replace(/@(['"])\r?\n[\s\S]*?^\1@/gm,'')
  function resolve(value) {
    const text = value.trim()
    const literal = /^(['"])([^'"$`*?\r\n]+)\1$/.exec(text)
    if (literal) return literal[2]
    if (/^(?:\(Get-Location\)|\$PWD|process\.cwd\(\))$/i.test(text)) return '.'
    const key = text.startsWith('$') ? text.toLowerCase() : text
    return bindings.get(key)
  }
  const expression = value => {
    const nested = /^Join-Path\s+\(Join-Path\s+\(Get-Location\)\s+(['"][^'"]+['"])\)\s+(['"][^'"]+['"])$/i.exec(value)
    if (nested && resolve(nested[1]) && resolve(nested[2])) return path.join(resolve(nested[1]),resolve(nested[2]))
    const resolved = /^\(Resolve-Path\s+(?:-(?:LiteralPath|Path)\s+)?(['"][^'"]+['"]|\$\w+)\)\.(?:Path|ProviderPath)$/i.exec(value)
    if (resolved) return resolve(resolved[1])
    const joined = /^Join-Path\s+(?:-Path\s+)?(\(Get-Location\)|\$\w+)\s+(?:-ChildPath\s+)?(['"][^'"]+['"])$/i.exec(value)
    const node = /^path\.join\((.+)\)$/.exec(value)
    const parts = joined ? joined.slice(1) : node ? node[1].split(',') : [value]
    const files = parts.map(resolve)
    if (files.every(Boolean)) return path.join(...files)
  }
  for (const line of outer.split(/[;\r\n]/)) {
    const binding = /^\s*(\$\w+)\s*=\s*(.+?)\s*$/.exec(line)
    if (binding) {
      const name = binding[1].toLowerCase()
      bindings.set(name,bindings.has(name) ? undefined : expression(binding[2]))
    }
  }
  for (const match of script.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*([^;\r\n]+)/g)) {
    bindings.set(match[1],bindings.has(match[1]) ? undefined : expression(match[2].trim()))
  }
  for (const match of script.matchAll(/\b(WriteAllText|WriteAllBytes|writeFileSync|writeFile|ReadAllText|ReadAllBytes|readFileSync)\(\s*(['"][^'"\n]+['"]|\$?\w+)/gi)) {
    const file = resolve(match[2])
    if (file) (/^read/i.test(match[1]) ? reads : writes).add(file)
  }
  for (const match of outer.matchAll(/\b(Set-Content|Add-Content|Out-File|Get-Content)\s+(?:-(?:Raw|LiteralPath|Path|FilePath)\s+)*(\$\w+|['"][^'"\r\n]+['"])/gi)) {
    const file = resolve(match[2])
    if (file) (/^get/i.test(match[1]) ? reads : writes).add(file)
  }
  const helpers = [...writes].filter(file => /\.py$/i.test(file))
  let helper
  if (helpers.length === 1 && /\bpython(?:3|\.exe)?\b/i.test(outer)) {
    const variable = [...bindings].find(([name,file]) => name.startsWith('$') && file === helpers[0])?.[0]
    if (variable && outer.split(/\r?\n/).some(line => /\bpython(?:3|\.exe)?\b/i.test(line) && line.toLowerCase().split(/\s+/).includes(variable))) helper = helpers[0]
  }
  const directory = helper ? path.dirname(helper) : undefined
  const python = pythonPaths('.',directory)
  for (const line of script.split('\n')) {
    python.observe(line)
    const opened = /\b(?:Document|load_workbook|ZipFile)\((\w+)\)/.exec(line)
    const file = opened && python.resolve(opened[1])
    if (file) reads.add(file)
  }
  for (const file of pythonWrites(script,directory)) writes.add(file)
  return {writes,reads,helper,directory}
}

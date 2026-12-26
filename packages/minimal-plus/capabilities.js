import { visualRequest, javaRequest, documentRequest } from './protocol.js'

const tools = [
  ['Node',/\bnode(?:\.exe)?\b/i,/\bv\d+\.\d+\.\d+\b/,new RegExp(`${visualRequest.source}|\\bnode\\b|\\.[cm]?js\\b`,'i')],
  ['Python',/\bpython(?:3|\.exe)?\b/i,/\bPython \d+\.\d+\.\d+\b/i,/python|文档|表格|excel|pdf/i],
  ['Java',/\bjava(?:\.exe)?\b/i,/(?:openjdk|java) version "[\d.]+/i,javaRequest],
  ['Maven',/\bmvn(?:\.cmd)?\b/i,/Apache Maven [\d.]+/i,javaRequest],
  ['Gradle',/\bgradle(?:\.bat)?\b/i,/Gradle [\d.]+/i,javaRequest],
  ['Chrome',/\b(?:chrome|google-chrome)(?:\.exe)?\b/i,/Google Chrome [\d.]+|bytes written to file .*\.png/i,visualRequest],
  ['Edge',/\bmsedge(?:\.exe)?\b/i,/Microsoft Edge [\d.]+|bytes written to file .*\.png/i,visualRequest],
  ['LibreOffice',/\b(?:soffice|libreoffice)(?:\.exe)?\b/i,/LibreOffice [\d.]+/i,documentRequest],
  ['Playwright',/\bplaywright\b/i,/Version \d+\.\d+\.\d+|\d+ passed/i,visualRequest],
]

const environments = new Map()
const ttl = 30 * 60 * 1000

export function rememberCapabilities(root, script, output, failed, now = Date.now()) {
  if (!root || !script) return
  if (/\b(?:nvm use|conda activate|npm (?:ci|install)|pip install|set-location|cd )|(?:\$env:|export )(?:PATH|JAVA_HOME)\s*=/i.test(script)) {
    environments.delete(root)
    return
  }
  if (script.length > 4096) return
  if (/^\s*node(?:\.exe)?\s+--test\b[^;&|\r\n]*$/i.test(script)) {
    const records = environments.get(root) ?? new Map()
    if (/--test-isolation=none\b/.test(script)) {
      if (!failed && records.get('spawn') > now && /(?:#|ℹ) pass [1-9]/.test(output) && /(?:#|ℹ) fail 0\b/.test(output)) records.set('compatible',now + ttl)
      else records.delete('compatible')
    } else if (failed && /spawn EPERM/i.test(output)) records.set('spawn',now + ttl)
    else if (!failed) {
      records.delete('compatible')
      records.delete('spawn')
    }
    environments.set(root,records)
    if (environments.size > 32) environments.delete(environments.keys().next().value)
  }
  for (const [name,command,evidence] of tools) {
    if (!command.test(script)) continue
    if (failed) {
      environments.get(root)?.delete(name)
      continue
    }
    if (!evidence.test(output)) continue
    if (!environments.has(root)) environments.set(root,new Map())
    environments.get(root).set(name,now + ttl)
    if (environments.size > 32) environments.delete(environments.keys().next().value)
  }
}

export function capabilityHint(root, request, now = Date.now()) {
  const records = environments.get(root)
  if (!records || !request || /检查环境|重新探测|重查|版本号/.test(request)) return ''
  const names = tools.filter(([name,,,relevant]) => records.get(name) > now && relevant.test(request)).map(([name]) => name)
  if (records.get('compatible') > now && /node:test|node --test|[cm]?js\b.*测试/i.test(request)) {
    return '本工作区近期 Node 测试遇到 spawn EPERM，--test-isolation=none 曾通过。仅在环境不变且无需进程隔离时复用，用户指定命令优先；说明隔离差异。'
  }
  return names.length ? `本工作区近期可用：${names.join('、')}。按需直接复用，环境变化或失败再核实。` : ''
}

import { visualRequest, javaRequest, documentRequest } from './protocol.js'

const tools = [
  ['Office COM 导出',/ExportAsFixedFormat|SaveAs2?\(/i,/\bPDF_BYTES=[1-9]\d*/i,documentRequest],
  ['Windows PDF 渲染',/render[-_]pdf\.ps1/i,/^RENDERED=.+\.png\s*$/im,documentRequest],
  ['Node',/\bnode(?:\.exe)?\b/i,/\bv\d+\.\d+\.\d+\b/,visualRequest],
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
  return names.length ? `本工作区近期可用：${names.join('、')}。按需直接复用，环境变化或失败再核实。` : ''
}

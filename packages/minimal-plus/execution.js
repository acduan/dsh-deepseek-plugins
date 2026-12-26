import path from 'node:path'

export function scriptOf(exec) {
  const args = exec.arguments ?? {}
  const script = exec.name === 'cua_run_code' ? args.code : /^(pwsh|bash|shell|exec_command)$/.test(exec.name) ? args.command ?? args.cmd : ''
  return typeof script === 'string' ? script : ''
}

export function failedOutput(text) {
  return /\[exit code: -?[1-9]\d*\]\s*$/i.test(text) ||
    /^(?:\s*(?:\[INFO\]\s+)?BUILD (?:FAILURE|FAILED)\b|\s*Traceback \(most recent call last\):|ModuleNotFoundError:|Error: sandbox-local:|npm (?:ERR!|error) code |\s*ERR_PNPM_|\s*ELIFECYCLE\b|\s*ERROR \d+ \([A-Z0-9]+\):|\s*ORA-\d+:)/im.test(text) ||
    /(?:^|[\s,{])['"]?(?:exit(?:[ _-]?code)?|returncode)['"]?\s*[:= ]\s*-?[1-9]\d*\b/im.test(text) ||
    /(?:^|[\s,{])['"]?status['"]?\s*[:= ]\s*-?[1-9]\d*\b(?=\s*(?:stdout|stderr|traceback))/im.test(text) ||
    /^\s*(?:[1-9]\d* failed\b|Tests run:.*\b(?:Failures|Errors):\s*[1-9]|exported\s*=\s*true\s+size\s*=\s*0\b)/im.test(text) ||
    /^\s*status\s*[:= ]\s*-?[1-9]\d?\s*$/im.test(text) ||
    /^(?:\s*ERR(?:OR)?:|\s*(?:export|render|conversion|preview) (?:failed|error)\b|\s*exported\s+(?:exists\s*=\s*false|length\s*:\s*0\b)|\s*exported\s*=\s*false|.*\.png\s+(?:not found|missing)\b)/im.test(text)
}

export function executionFailed(result, text, executable) {
  if (result.isError || [result.exitCode, result.returncode, result.structuredContent?.exitCode].some(code => Number.isInteger(code) && code !== 0)) return true
  return executable ? failedOutput(text) : /\[exit code: -?[1-9]\d*\]\s*$/.test(text)
}

function simpleSearch(script) {
  if (!/^\s*(?:rg|grep|git\s+grep)(?:\.exe)?\s/i.test(script) || /[\r\n`$]/.test(script.trim())) return false
  const command = script.trim().replace(/'[^']*'|"[^"\\]*"/g,'pattern')
  return /^[^'";&|<>]+(?:\|\s*Select-Object\s+-First\s+\d+)?$/i.test(command)
}

export function classifyResult(result, text, script, executable) {
  if (/^(?:Error:\s*)?交付守卫：/.test(text) && result.isError) return 'blocked'
  const codes = [result.exitCode,result.returncode,result.structuredContent?.exitCode].filter(Number.isInteger)
  const clean = text.trim()
  if ((clean === '[exit code: 1]' || !clean && codes.includes(1)) && codes.every(code=>code===1) && simpleSearch(script)) return 'empty'
  if (!executionFailed(result,text,executable)) return 'success'
  if (executable && /\b(?:Assertion(?:Failed)?Error(?: \[ERR_ASSERTION\])?:|[1-9]\d* failed\b|Tests run:.*\b(?:Failures|Errors):\s*[1-9])/im.test(text)) return 'defect'
  return 'error'
}

export function archiveAllowed(requests, script, root) {
  if (!/\.zip\b/i.test(script) || !/\b(?:ZipFile\s*\(|ZipFile\]::OpenRead|Expand-Archive\b|unzip\b|7z\s+[lx]\b)/i.test(script)) return true
  const files = [...script.matchAll(/(?:^|[\s,(=])(?:[rbf]{0,2}['"]([^'"\r\n]+\.zip)['"]|([^\s'"(),;]+\.zip)\b)/gi)]
  return files.length > 0 && files.every(match => {
    const raw = match[1] ?? match[2]
    if (/[$%{}]/.test(raw)) return false
    if (!root) return false
    const relative = path.relative(root, path.resolve(root, raw))
    if (!relative || path.isAbsolute(relative) || /^\.\.(?:[\\/]|$)/.test(relative)) return false
    const name = relative.replaceAll('\\', '/')
    return requests.some(request => {
      const position = request.indexOf(name)
      if (position < 0 || /[\w.\-/]/.test(request[position + name.length] ?? '')) return false
      const prefix = request.slice(0,position)
      return !/[\p{L}\d_.\-/]$/u.test(prefix) || /(?:使用|来自|读取|检查|解压|打开|包括|参考|附件|分析|处理|指定|合并|允许|仅用)$/.test(prefix)
    })
  })
}

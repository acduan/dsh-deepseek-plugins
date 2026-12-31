import path from 'node:path'

export function scriptOf(exec) {
  const args = exec.arguments ?? {}
  const script = exec.name === 'cua_run_code' ? args.code : /^(pwsh|bash|shell|exec_command)$/.test(exec.name) ? args.command ?? args.cmd : ''
  return typeof script === 'string' ? script : ''
}

export function shellFailureHint(name,script,text) {
  if (!/^(pwsh|bash|shell|exec_command)$/.test(name)) return ''
  if (/\b(?:ENAMETOOLONG|E2BIG)\b|argument list too long/i.test(text)) return '命令过长。先确认已有内容，改用短脚本或分段追加，避免重发整个文件。'
  if (name !== 'pwsh') return ''
  if (/<<-?\s*['"]?\w+['"]?\s*\r?\n/.test(script)) return '当前是 PowerShell，内嵌脚本请用 Here-String 配合管道，不使用 Bash 的 << 写法。'
  if (/[“”]/.test(script) && /^\s*\[exit code: 1\]\s*$/.test(text)) return 'PowerShell 字符串可能受弯引号影响。用 [char]0x201C 和 [char]0x201D 保留原字符，先检查已写入的内容。'
  return ''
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

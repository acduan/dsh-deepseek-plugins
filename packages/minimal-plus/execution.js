export function scriptOf(exec) {
  const args = exec.arguments ?? {}
  const script = exec.name === 'cua_run_code' ? args.code : /^(pwsh|powershell|bash|sh|shell|terminal|exec_command)$/i.test(exec.name) ? args.command ?? args.cmd : ''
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

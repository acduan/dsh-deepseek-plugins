import { realpathSync } from 'node:fs'
import path from 'node:path'

const shell = /^(pwsh|powershell|bash|sh|shell|terminal|exec_command)$/i
const database = /^(sql|execute_sql|sql_query|db_execute|query_sql)$/i
const scan = /\b(?:Get-ChildItem|gci|dir|ls)\b.*(?:-recurse\b|\/s\b)/i
const tempWrite = /(?:\b(?:out-file|set-content|add-content|new-item|export-csv)\b|>)[^;|\r\n]*\$env:(?:temp|tmp)\b/i
const driveRoot = /(?:^|[\s,'"(=])(?:[a-z]:[\\/](?:\*)?|\/)(?=[\s,'")]|$)/i
const table = String.raw`(?:\[[^\]\r\n]+\]|[\w#]+)(?:\.(?:\[[^\]\r\n]+\]|[\w#]+))*`
const wholeDelete = new RegExp(String.raw`\bdelete\s+(?:from\s+)?${table}\s*(?=;|$|['"\x60])`, 'i')

function canonical(target) {
  let current = target
  while (true) {
    try {
      return path.resolve(realpathSync.native(current), path.relative(current, target))
    } catch (error) {
      const parent = path.dirname(current)
      if (error.code !== 'ENOENT' || current === parent) return null
      current = parent
    }
  }
}

export function within(root, file) {
  const base = canonical(path.resolve(root))
  const dest = canonical(path.resolve(root, file))
  if (!base || !dest) return false
  const relative = path.relative(base, dest)
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

function targets(name, args) {
  if (name === 'apply_patch') {
    return [...String(args.input ?? args.patch ?? '').matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)]
      .map(match => match[1].trim())
  }
  if (!/^(?:write|edit|create_file|fs_write|str_replace|notebook_edit)$/.test(name)) return []
  return [args.file_path ?? args.path ?? args.filePath ?? args.filename ?? args.target_file ?? args.file ?? args.target].flat().filter(file => typeof file === 'string')
}

export function risk(name, args, root, config = {}) {
  const check = file => {
    const dest = path.resolve(root, file)
    if ((config.protectedPaths ?? ['.git', '.env']).some(folder => within(path.resolve(root, folder), dest))) return 'protected'
    if (![root, ...(config.allowPaths ?? [])].some(folder => within(path.resolve(root, folder), dest))) return 'scope'
  }
  if (root) for (const file of targets(name, args)) {
    const reason = check(file)
    if (reason) return reason
  }
  const isShell = shell.test(name)
  if (!isShell && !database.test(name)) return
  const command = String(args.command ?? args.cmd ?? args.query ?? args.sql ?? '')
  if (isShell && command.split(/[;|\r\n]/).some(part => scan.test(part) && driveRoot.test(part))) return 'scan'
  if (isShell && root && config.guardShellWrites !== false) {
    if (tempWrite.test(command) || /\b(?:New-Item|mkdir)\b[^;\r\n]*\$env:(?:TEMP|TMP)\b/i.test(command)) return 'scope'
    for (const part of command.split(/[;\r\n]/)) {
      const write = /(?:^|[|&\s])(?:Set-Content|Add-Content|Out-File|Clear-Content|(?:New|Set|Move|Copy|Remove|Rename)-Item(?:Property)?|mkdir|rmdir|del|move|copy|tee|touch|truncate|chmod|chown|cp|mv|rm|git\s+(?:apply|checkout|reset|clean|stash|commit|merge|rebase|pull|init|clone))\s+/i.exec(part)
      const redirect = /(?:^|\s)\d*>>?(?![>&])\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|<>]+))/g
      for (const match of part.matchAll(redirect)) {
        const reason = check(match[1] ?? match[2] ?? match[3])
        if (reason) return reason
      }
      if (!write) continue
      const operands = part.slice(write.index + write[0].length)
      for (const match of operands.matchAll(/(?:^|[\s=(>])(?:"([^"\n]+)"|'([^'\n]+)'|([^\s;&|<>]+))/g)) {
        const file = match[1] ?? match[2] ?? match[3]
        if (!/^(?:[a-z]:[\\/]|\.{1,2}[\\/]|[\\/]|\.git(?:[\\/]|$)|\.env$)|[\\/]\.\.[\\/]/i.test(file)) continue
        const reason = check(file)
        if (reason) return reason
      }
    }
  }
  if (isShell && !/\b(?:sqlcmd(?:\.exe)?|invoke-sqlcmd|psql|mysql|sqlite3|ExecuteNonQuery|Invoke-DbaQuery)\b/i.test(command)) return
  const sql = command.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\r\n]*/g, ' ')
  if (/\b(?:truncate\s+table|drop\s+(?:database|table))\b/i.test(sql) || wholeDelete.test(sql)) return 'data'
}

export const feedback = {
  archive: '压缩资源未获明确授权或路径无法确认。列目录、读取内容和解压落盘权限不同。不要换路径重试；确需使用时请用户指定文件及允许的操作。',
  protected: '禁止修改受保护路径。',
  scope: '超出本次任务允许的改动范围或路径无法确认。请使用工作区内路径。',
  scan: '不要递归扫描整盘。仅检查指定项目或明确的工具路径；辅助验证不可用时说明限制。',
  data: '检测到清表、删表或删库。停止直接执行，先提交影响范围、备份及回滚方案；测试清理仅限本次标记的数据。',
  repeat: '相同验证反复失败。先修复具体原因或说明未验证项，不得更换工具盲试。',
  office: '文档转换引擎连续报错。停止搜索软件和重复渲染；回读原件核对内容，并注明未完成版式验证。',
}

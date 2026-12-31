import path from 'node:path'
import { pythonPaths } from './python-paths.js'
import { artifactPaths } from './artifact-paths.js'
import { scriptOf } from './execution.js'
import { within } from './policy.js'

const suffix = /\.(?:(?:zip|zipx|rar|7z|z7)(?:\.\d{3})?|[rz]\d{2}|tar|tgz|tbz2?|txz|tzst|tlz|gz|gzip|bz2?|bzip2|xz|lzma|lz4?|lzh|lha|lzo|zst|zstd|z|cab|arj|cpio|iso|wim|jar|war|ear|apk|deb|rpm)/i
const archive = new RegExp(`${suffix.source}$`,'i')
const names = new RegExp(String.raw`["'“‘《]([^"'“”‘’《》\r\n]+${suffix.source})["'”’》]|(?:^|[\s,;，；、：@=(<>|])([^\s,;，；、：@=()<>|"'“”‘’《》]+${suffix.source})(?![\w./\\-])`,'gi')
const office = /\.(?:doc[xm]|dot[xm]|xls[xmb]|xlt[xm]|ppt[xm]|pot[xm]|pps[xm]|od[tsgp])(?=$|[\s'"),;])/i
const denied = /禁止|不得|不要|不许|不可|不能|不允许|不授权|无需|不必|(?:不|别)(?:再)?(?:读|看|用|使|打|解|查|访|列)|勿|撤销|取消授权|\b(?:do not|don't|never|forbid|revoke)\b/i
const instruction = /^(?:请帮我|请|帮我|同时|也|并|先|再)?(?:仅|只)?(?:允许|授权|禁止|不得|不要|不许|不可|不允许|不授权|无需|不必|别|勿|撤销|取消授权|不)?(?:再)?(?:读取|读|打开|解压缩?|解包|查看|列出|列举|列目录|浏览|访问|检查|分析|使用|包括|参考|附件|处理|合并|指定|来自|用|把|将)/
const dynamic = /[$%{}*?\[\]`\x00]/
const LIST = 1
const READ = 2
const EXTRACT = 3
const listing = /列目录|列出|列举|文件名|文件列表|文件清单|目录结构|查看目录|(?:仅|只).{0,30}目录|\b(?:list|filenames?|zipinfo)\b|\b(?:7z[arz]?|rar|unrar)\s+l\b|\b(?:tar\s+-?\w*t\w*|unzip\s+-[lZ])\b/i
const extracting = /解压|解包|展开压缩包|\b(?:extract|unpack|unzip(?!\s+-[lZ])|Expand-Archive)\b|\b(?:7z[arz]?|rar|unrar)\s+[xe]\b|\btar\s+-?\w*x\w*\b/i

function resolvePath(root, folder, file) {
  if (!root || !file || typeof folder !== 'string' || dynamic.test(file) || dynamic.test(folder)) return
  const absolute = path.resolve(root,folder.replaceAll('\\','/'),file.replaceAll('\\','/'))
  const relative = path.relative(root,absolute)
  if (!relative || path.isAbsolute(relative) || /^\.\.(?:[\\/]|$)/.test(relative)) return
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute
}

export function updateArchiveAccess(grants, request, root) {
  let current = []
  for (const clause of request.replaceAll('`','"').split(/[。；;，,\r\n]|(?:并且|并|然后)(?=解压|列出|读取)|(?=不要解压|不能解压|禁止解压|不解压)/)) {
    const files = [...clause.matchAll(names)]
    if (files.length && /启动|运行|执行|\b(?:run|start|launch)\b/i.test(clause) && !/读取|列出|解压|\b(?:read|list|extract)\b/i.test(clause) && files.every(match => /\.jar$/i.test(match[1] ?? match[2]))) continue
    if (files.length) {
      current = files.map(match => resolvePath(root,'',match[1] ?? match[2].replace(instruction,'').replace(/^(?:撤销|取消授权)/,''))).filter(Boolean)
    }
    const negative = denied.test(clause)
    const extract = extracting.test(clause)
    const list = listing.test(clause)
    const global = /任何压缩|所有压缩|全部压缩|所有归档|全部授权|all archives/i.test(clause)
    if (!files.length && !extract && !list && !/压缩|归档|撤销|archive|zip/i.test(clause)) continue
    const targets = global || !current.length ? [...grants.keys()] : current
    if (negative) {
      const ceiling = extract ? READ : /读取内容|读取文件内容|读取包内|read contents/i.test(clause) ? LIST : 0
      for (const target of targets) {
        if (!ceiling) grants.delete(target)
        else if (grants.has(target)) grants.set(target,Math.min(grants.get(target),ceiling))
      }
    } else if (files.length) {
      for (const target of current) grants.set(target,extract ? EXTRACT : list ? LIST : READ)
    } else if (list && /仅|只|only/i.test(clause)) {
      for (const target of targets) if (grants.has(target)) grants.set(target,LIST)
    }
  }
}

const archiveTool = /\b(?:Expand-Archive|unzip|zipinfo|gunzip|bunzip2|unxz|unzstd|zcat|bzcat|xzcat|zstdcat|unrar|unar)\b|\b(?:7z[arz]?|rar|jar)(?:\.exe)?["']?\s+(?:-\S+\s+)*-?[lxtpevb]\w*\b|\bpython[\d.]*\s+-m\s+(?:zipfile|tarfile)\s+-(?:l|e|t)\b/i
const archiveApi = /\b(?:unpack_archive|extract_archive|ZipFile\]::(?:OpenRead|Open|ExtractToDirectory)|ZipFile|RarFile|SevenZipFile|TarFile|(?:tarfile|gzip|bz2|lzma)\.open)\s*\(/i
const unpackFlags = /\b(?:bsdtar|tar|gtar|gzip|bzip2|xz|zstd|lz4)(?:\.exe)?["']?\s+(?:[a-z]*[xt][a-z]*\b|(?:[^;|\r\n]*?\s)?(?:--(?:list|extract|get|decompress|test)\b|-[a-z]*[xtdl][a-z]*\b))/i
const fileRead = /\b(?:Get-Content|Get-ChildItem|Get-Item|Get-FileHash|Select-String|gc|gci|cat|type|head|tail|less|more|ls|dir|find|rg|file|strings|xxd)\s|\b(?:open|OpenRead|readFile(?:Sync)?|readAllBytes|read_bytes|createReadStream|glob|rglob|listdir|extractAll)\s*\(/i
const createOnly = /\b(?:ZipFile|SevenZipFile|TarFile|(?:tarfile|gzip|bz2|lzma)\.open|open)\s*\(\s*(?:[rbf]{0,2}['"][^'"\r\n]+['"]|[\w.]+)\s*,\s*(?:mode\s*=\s*)?['"][wx][bt]?(?::\w+)?['"]/gi
const extensionFilter = new RegExp(String.raw`(?:^|[\s'",=])${suffix.source}(?=$|[\s'",;])`,'i')
const readTool = /^(?:read|read_file|read_files|read_image|fs_read|file_read|list_files|glob|search_files)$/i
const unpackTool = /^(?:(?:list|read|extract|unpack)_archive|unzip)$/i

function operation(command, source) {
  if (/\b(?:Expand-Archive|ExtractToDirectory|unpack_archive|extract_archive|unar)\b/i.test(command) || /\.extract(?:all|To|ToFile)?\s*\(/i.test(source)) return EXTRACT
  if (/\b(?:7z[arz]?|rar|unrar|jar)(?:\.exe)?["']?\s+(?:-\S+\s+)*-?[xe]\b/i.test(command)) return /\s-so\b/i.test(command) && !/[>|]/.test(command) ? READ : EXTRACT
  if (/\b(?:bsdtar|tar|gtar)(?:\.exe)?["']?\s+(?:[a-z]*x[a-z]*\b|.*?(?:--extract|--get|-[a-z]*x[a-z]*\b))/i.test(command)) return /\s(?:--to-stdout|-[a-zA-Z]*O[a-zA-Z]*)\b/.test(command) && !/[>|]/.test(command) ? READ : EXTRACT
  if (/\b(?:gunzip|bunzip2|unxz|unzstd|gzip|bzip2|xz|zstd|lz4)(?:\.exe)?\s/i.test(command)) {
    if (/\s(?:--list|-\w*l\w*)\b/.test(command)) return LIST
    return /\s(?:--stdout|--test|-\w*[ct]\w*)\b/.test(command) && !/[>|]/.test(command) ? READ : EXTRACT
  }
  if (/\bunzip(?:\.exe)?\s/i.test(command)) {
    if (/\s-\w*[lZv]\w*\b/.test(command)) return LIST
    return /\s-\w*[pct]\w*\b/.test(command) && !/[>|]/.test(command) ? READ : EXTRACT
  }
  if (/\bpython[\d.]*\s+-m\s+(?:zipfile|tarfile)\s+-e\b/i.test(command)) return EXTRACT
  if (/\b(?:Get-Content|cat|readFile(?:Sync)?|readAllBytes|createReadStream)\b/i.test(command) || /\.(?:read|readall|testzip)\s*\(/i.test(source)) return READ
  if (/\b(?:Get-ChildItem|Get-Item|gci|ls|dir|zipinfo)\b|\b(?:7z[arz]?|rar|unrar)(?:\.exe)?["']?\s+(?:-\S+\s+)*l\w*\b|\b(?:bsdtar|tar|gtar|jar)(?:\.exe)?["']?\s+(?:[a-z]*t[a-z]*\b|.*?(?:--list|-[a-z]*t[a-z]*\b))|\bpython[\d.]*\s+-m\s+(?:zipfile|tarfile)\s+-l\b/i.test(command)) return LIST
  if (archiveApi.test(command) && /\.(?:namelist|infolist|getnames|getmembers|Entries)\b/i.test(source)) return LIST
  return READ
}

function officePath(expression) {
  const literal = /^(?:\[(?:System\.)?IO\.Path\]::GetFullPath\(\()?(?:Join-Path\s+(?:\(Get-Location\)|\$\w+)\s+)?(?:\('[^']*'\s*\+\s*\[guid\]::NewGuid\(\)\.ToString\('N'\)\s*\+\s*)?['"]([^'"$`]+)['"]\)*$/i.exec(expression)
  return literal && office.test(literal[1]) && !suffix.test(literal[1]) && !dynamic.test(literal[1]) ? literal[1] : undefined
}

function officeParameters(source) {
  const safe = new Set()
  if (!/\bfunction\b/i.test(source) || !office.test(source)) return safe
  const paths = new Map()
  for (const match of source.matchAll(/^\s*(\$\w+)\s*=\s*([^;\r\n]+)/gim)) {
    const name = match[1].toLowerCase()
    paths.set(name,paths.get(name) !== false && Boolean(officePath(match[2].trim())))
  }
  for (const match of source.matchAll(/\bfunction\s+([\w-]+)\s*\(\s*(?:\[string\])?(\$\w+)\s*\)\s*\{([^{}]*)/gi)) {
    const parameter = match[2].toLowerCase()
    if (!/ZipFile\]::OpenRead\(/i.test(match[3]) || paths.has(parameter)) continue
    const calls = [...source.matchAll(new RegExp(`\\b${match[1]}\\b(?!\\s*\\()\\s+(\\S+)`,'gi'))]
    if (calls.length && calls.every(call => paths.get(call[1].toLowerCase()))) safe.add(parameter)
  }
  return safe
}

function resolveArchiveArgument(command, bindings, officePaths) {
  const assignment = /^\s*(\$\w+)\s*=(.*)$/.exec(command)
  if (assignment) {
    const variable = assignment[1].toLowerCase()
    const value = assignment[2].trim()
    const literal = /^(?:Join-Path\s+(?:\(Get-Location\)|\$PWD)\s+)?(['"])([^'"$`]+)\1$/i.exec(value) ??
      /^\(?Resolve-Path\s+(?:-(?:LiteralPath|Path)\s+)?(['"])([^'"$`]+)\1(?:\)\.(?:Path|ProviderPath))?$/i.exec(value)
    const file = literal?.[2] ?? officePath(value)
    if (file && !dynamic.test(file)) bindings.set(variable,file)
    else bindings.delete(variable)
  }
  return command.replace(/(ZipFile\]::(?:OpenRead|Open|ExtractToDirectory)\(\s*)(\$\w+)(?=\s*[,\)])/gi,(match,prefix,variable) => {
    const file = bindings.get(variable.toLowerCase())
    if (file) return `${prefix}'${file}'`
    return officePaths.has(variable.toLowerCase()) ? '' : match
  })
}

function officeChecks(source,root,folder) {
  if (!root || typeof folder !== 'string') return source
  const {directory,helper} = artifactPaths(source)
  const paths = pythonPaths('.',helper && within(root,path.resolve(root,folder,helper)) ? directory : undefined)
  let imported = false
  return source.split('\n').map(line => {
    if (/^\s*from zipfile import ZipFile\s*$/.test(line)) imported = true
    paths.observe(line)
    const check = /^\s*with\s+(?:zipfile\.)?ZipFile\((\w+)(?:,\s*['"]r['"])?\)\s+as\s+\w+:\s*$/.exec(line)
    if (!check || !imported && !line.includes('zipfile.ZipFile')) return line
    const file = resolvePath(root,folder,paths.resolve(check[1]))
    return file && office.test(path.extname(file)) && !suffix.test(file) && within(root,file) ? '' : line
  }).join('\n')
}

function buildMetadata(command,root,folder) {
  const match = /^\s*(?:Get-Item|Get-ChildItem|Test-Path)\s+(?:-(?:Literal)?Path\s+)?(['"]?)((?:[\w.-]+[\\/])*(?:target|build[\\/]libs)[\\/](?:\*|[\w.-]+)\.jar)\1(?:\s*\|\s*Select-Object\s+(?:Name|FullName|Length|LastWriteTime)(?:\s*,\s*(?:Name|FullName|Length|LastWriteTime))*)?\s*$/i.exec(command)
  if (!match) return false
  const target = resolvePath(root,folder,match[2].replace('*','artifact'))
  return target && within(root,target)
}

export function updateLaunchAccess(launches,request,root) {
  for (const clause of request.split(/[。；;，,\r\n]/)) {
    if (!/启动|运行|执行|\b(?:run|start|launch)\b/i.test(clause)) continue
    if (denied.test(clause)) {
      launches.clear()
      continue
    }
    if (!/^\s*(?:请|允许|授权|请帮我)?(?:启动|运行|执行|run\b|start\b|launch\b)/i.test(clause)) continue
    for (const match of clause.matchAll(names)) {
      const file = match[1] ?? match[2].replace(/^(?:请|允许|授权)?(?:启动|运行|执行)/,'')
      const target = resolvePath(root,'',file)
      if (target && /\.jar$/i.test(target)) launches.add(target)
    }
  }
}

export function launchBlocked(launches,exec,root) {
  const source = scriptOf(exec)
  if (!/\bjava(?:\.exe)?['"]?\s+(?:-ArgumentList\s+)?['"]?-jar\b/i.test(source)) return false
  const folder = exec.arguments?.workdir ?? exec.arguments?.cwd ?? ''
  const files = [...source.matchAll(/-jar['"]?[,\s]+(?:['"]([^'"]+\.jar)['"]|([^'"\s;,]+\.jar)\b)/gi)]
  return !files.length || files.some(match => {
    const target = resolvePath(root,folder,match[1] ?? match[2])
    return !target || !within(root,target) || !launches?.has(target)
  })
}

export function archiveAllowed(grants, exec, root) {
  const args = exec.arguments ?? {}
  const allowed = (file,level) => {
    const target = resolvePath(root,args.workdir ?? args.cwd ?? '',file)
    return Boolean(target && grants?.get(target) >= level && within(root,target))
  }
  if (readTool.test(exec.name) || unpackTool.test(exec.name)) {
    const files = [args.file_path,args.path,args.filePath,args.filename,args.file,args.paths,args.files,args.archive,args.archive_path,args.archivePath,args.source,args.pattern].flat().filter(file => typeof file === 'string')
    if (unpackTool.test(exec.name) && !files.some(file => archive.test(file) || office.test(file))) return false
    const level = /^(?:unzip|extract_archive|unpack_archive)$/i.test(exec.name) ? EXTRACT : /^(?:list_archive|list_files|glob)$/i.test(exec.name) ? LIST : READ
    return files.every(file => !archive.test(file) || allowed(file,level))
  }
  const script = scriptOf(exec)
  if (!script) return true
  const source = script.replace(createOnly,'')
  const changesFolder = /(?:^|[;&|\r\n])\s*(?:cd|chdir|Set-Location|Push-Location)\s|\b(?:os\.chdir|process\.chdir)\s*\(/i.test(source)
  const bindings = new Map()
  const officePaths = officeParameters(source)
  const inspected = !changesFolder && source.includes('ZipFile(') ? officeChecks(source,root,args.workdir ?? args.cwd ?? '') : source
  for (const part of inspected.split(/[;\r\n]|&&|\|\|/)) {
    if (!changesFolder && buildMetadata(part,root,args.workdir ?? args.cwd ?? '')) continue
    const command = resolveArchiveArgument(part,bindings,officePaths)
    const dedicated = archiveTool.test(command.replace(/-jar\b/gi,'')) || archiveApi.test(command) || unpackFlags.test(command)
    if (!dedicated && (!suffix.test(command) || !fileRead.test(command))) continue
    if (extensionFilter.test(command)) return false
    const files = [...command.matchAll(names)].map(match => match[1] ?? match[2])
    if (!files.length) {
      if (dedicated && !office.test(command)) return false
      continue
    }
    const level = operation(command,source)
    if (changesFolder || !files.every(file => allowed(file,level))) return false
  }
  return true
}

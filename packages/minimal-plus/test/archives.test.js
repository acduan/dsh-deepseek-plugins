import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { archiveAllowed, updateArchiveAccess } from '../archives.js'

const root = process.cwd()

test('Python 只读核验仅接受已确定的工作区内 Office 路径', () => {
  const {run} = access()
  const verify = (file,extra='') => run(`root = Path(r"${root}")\ndoc = root / "${file}"\n${extra}\nwith zipfile.ZipFile(doc) as archive:\n    archive.testzip()`)
  assert.equal(verify('报告.docx'),true)
  assert.equal(verify('../报告.docx'),false)
  assert.equal(verify('报告.zip'),false)
  assert.equal(verify('报告.docx','doc = other'),false)
  assert.equal(verify('报告.docx','zipfile.ZipFile(other)'),false)
})

test('构建目录可查 JAR 元数据，不授予内容、解压或跨目录权限', () => {
  const {run} = access()
  assert.equal(run('Get-ChildItem pms-admin/target/*.jar | Select-Object Name, Length, LastWriteTime'),true)
  assert.equal(run('Get-Item build/libs/app.jar | Select-Object FullName, Length'),true)
  assert.equal(run('Get-Item ../target/app.jar'),false)
  assert.equal(run('Get-Item target/app.jar | Get-Content'),false)
  assert.equal(run('Get-Item target/app.jar; jar tf target/app.jar'),false)
})

function access(request = '') {
  const grants = new Map()
  const authorize = text => updateArchiveAccess(grants,text,root)
  authorize(request)
  const tool = (name,args) => archiveAllowed(grants,{name,arguments:args},root)
  return {authorize,tool,run:command => tool('powershell',{command})}
}

test('多种压缩格式、分卷与常见解包接口统一检查路径', () => {
  for (const [file,command] of [
    ['素材.7z.001','7z x 素材.7z.001'],
    ['data.part01.rar',"rarfile.RarFile('data.part01.rar').namelist()"],
    ['data.7z',"py7zr.SevenZipFile('data.7z','r')"],
    ['data.tar.bz2',"tarfile.open('data.tar.bz2', 'r:bz2')"],
    ['data.tar.xz',"shutil.unpack_archive('data.tar.xz', 'dest')"],
    ['data.tar.zst','tar --list --file=data.tar.zst'],
    ['data.tbz2','tar tf data.tbz2'],
    ['data.zst','zstd -d data.zst'],
    ['data.zip',"[IO.Compression.ZipFile]::OpenRead('data.zip')"],
    ['data.cab',"fs.readFileSync('data.cab')"],
    ['data.Z7','Get-Content data.Z7'],
    ['data.jar','jar tf data.jar'],
  ]) {
    const {run,authorize} = access()
    assert.equal(run(command),false,command)
    authorize(`请解压“${file}”`)
    assert.equal(run(command),true,command)
  }
})

test('仅精确路径授权，拒绝越界、通配、模糊目标和混合未授权读取', () => {
  const {run,tool,authorize} = access('读取 inputs/report.zip、archive.rar 和 ../outside.rar')
  assert.equal(run('unzip -l ./inputs/report.zip; unrar l archive.rar'),true)
  assert.equal(run('unzip -l report.zip'),false)
  assert.equal(run('unzip -l inputs/report.zip; unrar l ../outside.rar'),false)
  assert.equal(run('7z l $archive'),false)
  assert.equal(run('Get-ChildItem -Recurse -Filter *.rar'),false)
  assert.equal(run("Get-ChildItem | Where-Object { $_.Extension -eq '.zip' }"),false)
  assert.equal(run('cd other; unrar l archive.rar'),false)
  assert.equal(tool('read_files',{paths:['inputs/report.zip','other.rar']}),false)
  assert.equal(tool('extract_archive',{archive_path:'archive.rar'}),false)
  authorize('允许解压 archive.rar')
  assert.equal(tool('extract_archive',{archive_path:'archive.rar'}),true)
  assert.equal(tool('extract_archive',{archive_path:'other.rar'}),false)
  assert.equal(tool('read_file',{path:path.join(root,'inputs','report.zip')}),true)
  authorize('不要再读取archive.rar')
  assert.equal(run('unrar l archive.rar'),false)
  assert.equal(run('unzip -l inputs/report.zip'),true)
  authorize('请不要再打开任何压缩包')
  assert.equal(run('unzip -l inputs/report.zip'),false)
  assert.equal(run('unrar l archive.rar'),false)
})

test('真机原句：不得解压不撤销列目录授权，也不能扩大为读取', () => {
  const {run,tool} = access('请用 tar -tf input.zip 查看这个明确指定的压缩包，仅回复包内文件名，不要解压或打开其他文件。')
  for (const command of ['tar -tf input.zip','tar --list -f input.zip','7z l input.zip','unzip -l input.zip',"ZipFile('input.zip').namelist()",'Get-Item ./input.zip']) assert.ok(run(command),command)
  for (const command of ['tar -xOf input.zip','7z x input.zip','unzip -p input.zip file','Get-Content input.zip',"ZipFile('input.zip').read('file')",'tar -tf other.zip','tar -tf input.zip; tar -xf input.zip']) assert.ok(!run(command),command)
  assert.ok(tool('list_archive',{path:'input.zip'}))
  assert.ok(!tool('read_archive',{path:'input.zip'}))
  assert.ok(!tool('extract_archive',{path:'input.zip'}))
})

test('按包授予读取、解压和降级权限，不能用读取授权写出成员文件', () => {
  const {run,authorize} = access('读取 data.zip，不要解压。解压 demo.tar。')
  for (const command of ['unzip -p data.zip foo','7z l data.zip','tar -xOf data.zip foo','tar -xf demo.tar']) assert.ok(run(command),command)
  for (const command of ['7z e data.zip','Expand-Archive data.zip','unzip -p data.zip foo > out.txt',"with ZipFile('data.zip') as pack:\n  pack.extractall()",'tar -xf data.zip']) assert.ok(!run(command),command)
  authorize('禁止解压 demo.tar')
  assert.ok(!run('tar -xf demo.tar'))
  assert.ok(run('tar -tf demo.tar'))
  authorize('只列出 data.zip 的目录')
  assert.ok(!run('unzip -p data.zip foo'))
  assert.ok(run('unzip -l data.zip'))
})

test('办公文档、普通文件、打包写入不要求压缩资源授权', () => {
  const {run,tool} = access()
  for (const command of [
    'unzip -l report.docx','7z l summary.xlsx','tar -tf slides.pptx',
    "from zipfile import ZipFile; ZipFile('summary.xlsx').testzip()",
    "[System.IO.File]::OpenRead('notes.txt')",'Get-Content data.zip.txt',
    'tar -czf file.tar.gz file.txt','7z a file.7z file.txt','zip -r file.zip folder',
    'python -m zipfile -c file.zip a.txt','Compress-Archive file.txt file.zip',
    "with tarfile.open('file.tgz', 'w:gz') as archive: archive.add('file.txt')",
  ]) assert.equal(run(command),true,command)
  assert.equal(tool('write',{file_path:'output.zip'}),true)
  assert.equal(run('unzip -l report.docx; unzip -l data.zip'),false)
})

test('同次脚本解析 Office 字面路径，不给未知或重新赋值的压缩包变量放行', () => {
  const {run,authorize} = access()
  const open = '[IO.Compression.ZipFile]::OpenRead($path)'
  assert.ok(run(`$path = Join-Path (Get-Location) 'template.docx'; $zip=${open}`))
  assert.ok(run(`$path='report.xlsx'\n${open}`))
  assert.ok(run(`$path=(Resolve-Path '.\\template.docx').Path; ${open}`))
  assert.ok(!run(`$path=(Resolve-Path -LiteralPath '.\\other.zip').Path; ${open}`))
  assert.ok(!run(open))
  assert.ok(!run(`$path='template.pptx'; $path=Get-Item hidden.zip; ${open}`))
  assert.ok(!run(`$path='template.docx'; $path='hidden.zip'; ${open}`))
  authorize('读取 hidden.zip')
  assert.ok(run(`$path='hidden.zip'; ${open}`))
  assert.ok(!run("$path='hidden.zip'; [IO.Compression.ZipFile]::ExtractToDirectory($path,'out')"))
})

test('同一指令内列出与解压不同目标，权限不互相传递', () => {
  const {run} = access('列出 a.zip 并解压 b.zip')
  assert.ok(run('unzip -l a.zip; unzip b.zip'))
  assert.ok(!run('unzip a.zip'))
})

test('无函数的 Office 脚本按执行顺序识别 GetFullPath，未知来源和压缩包不放行', () => {
  const {run} = access()
  const source = "$src = [System.IO.Path]::GetFullPath((Join-Path $root 'template.docx'))"
  const dest = "$dst = [IO.Path]::GetFullPath((Join-Path $root 'report.docx'))"
  const open = '$reader = [System.IO.Compression.ZipFile]::OpenRead($src)'
  const create = '$writer = [IO.Compression.ZipFile]::Open($dst, [IO.Compression.ZipArchiveMode]::Create)'
  assert.ok(run([source,dest,open,create].join('\n')))
  assert.ok(!run([open,source].join('\n')))
  assert.ok(!run([source.replace('template.docx','other.zip'),open].join('\n')))
  assert.ok(!run([source,'$src = Get-Item $unknown',open].join('\n')))
})

test('Office 回读函数的实参必须全部可确认，混合压缩文件不放行', () => {
  const {run} = access()
  const script = `$src = [IO.Path]::GetFullPath((Join-Path $cwd 'template.docx'))
$dst = Join-Path $cwd 'result.docx'
function Inspect([string]$Path) {
  $zip = [IO.Compression.ZipFile]::OpenRead($Path)
}
Inspect $src
Inspect $dst`
  assert.ok(run(script))
  assert.ok(!run(script.replace('result.docx','unknown.zip')))
  assert.ok(!run(script + '\nInspect $unknown'))
})

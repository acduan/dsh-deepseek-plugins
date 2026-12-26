import { failedOutput } from './execution.js'
import { javaRequest, frontendRequest, dashboardRequest, databaseRequest, reportRequest } from './protocol.js'

export const experienceFile = 'PROJECT_EXPERIENCE.md'

const word = /\b(?:word|docx)\b|文档|排版/i
const pdf = /pdf|预览|渲染|分页|word|docx|排版|文档/i
const python = /python|脚本|代码|开发|调试|word|docx|文档/i
const lessons = [
  ['docx', word, 'Word', 'python-docx 曾用于处理 DOCX，优先复用，避免重探安装目录。'],
  ['wps', pdf, 'Word', 'WPS 曾成功导出 PDF，先尝试原件导出，不必遍历 Office 安装目录。'],
  ['wordCom', pdf, 'Word', 'Word.Application COM 接口曾通过 ExportAsFixedFormat 导出非空 PDF，不据此判断 Office 品牌。'],
  ['preview', pdf, '预览', 'PyMuPDF 曾用于分页预览，可批量渲染后只复验改动页。'],
  ['xlsx', /excel|xlsx|表格/i, 'Excel', 'openpyxl 曾用于处理 XLSX，可先用它回读工作簿。'],
  ['pptx', /ppt|演示稿|幻灯片/i, 'PowerPoint', 'python-pptx 曾用于处理 PPTX，可先用它回读幻灯片。'],
  ['unpack', python, 'Python', '曾出现重复解包错误，先检查报错行输入的结构和元素数量，再修改脚本。'],
  ...[8,11,17,21,25].map(version => [`java${version}`, javaRequest, 'Java', `曾检测到 Java ${version}，核对本次构建使用的 JDK。`]),
  ['wrapper', javaRequest, 'Java', '项目 Maven Wrapper 曾构建成功，优先使用项目自带版本。'],
  ['maven', javaRequest, 'Java', 'Maven 曾构建成功；先验证受影响模块，打包不代表测试通过。'],
  ['gradle', javaRequest, 'Java', 'Gradle 曾构建成功，优先验证相关子项目。'],
  ...['npm','pnpm','yarn'].map(manager => [manager, frontendRequest, '前端', `曾使用 ${manager} 完成构建，请先核对当前锁文件。`]),
  ['vite', frontendRequest, '前端', 'Vite 曾完成生产构建，交互仍需实际页面验证。'],
  ['dashboard', dashboardRequest, '大屏', '大屏曾通过 Playwright 用例，复用用例并检查目标分辨率。'],
  ...['MySQL','MariaDB','PostgreSQL','SQL Server','Oracle','SQLite'].map(engine => [engine, databaseRequest, '数据库', `曾识别 ${engine}，复核目标数据源和 SQL 方言后再执行。`]),
  ...['FineReport','UReport','JasperReports'].map(engine => [engine, reportRequest, '报表', `${engine} 曾完成报表导出，复核模板参数、汇总与分页。`]),
]

function developmentEvidence(results, command, output, failed, candidates) {
  function record(key, proven, group = []) {
    candidates.add(key)
    if (failed || !proven) return
    for (const prior of group) if (prior !== key) results.set(prior, false)
    results.set(key, true)
  }
  if (/\b(?:java|mvnw?)(?:\.exe|\.cmd)?\s+-(?:-?version|v)\b/i.test(command)) {
    const version = /(?:openjdk version|java version)[: ]+"?(?:1\.)?(8|11|17|21|25)\b/i.exec(output)?.[1]
    if (version) record(`java${version}`, true, ['java8','java11','java17','java21','java25'])
  }
  const build = /(?:^|[\s/\\])(?:mvnw?|gradlew?)(?:\.cmd|\.bat)?\s+[^\n;|]*\b(?:verify|package|install|test|build|compile)\b/i.test(command)
  if (build) {
    const key = /\bgradlew?\b/i.test(command) ? 'gradle' : /\bmvnw\b/i.test(command) ? 'wrapper' : 'maven'
    record(key, /\bBUILD SUCCESS(?:FUL)?\b/.test(output))
  }
  const manager = /\b(npm|pnpm|yarn)(?:\.cmd)?\s+(?:run\s+)?build\b/i.exec(command)?.[1]?.toLowerCase()
  if (manager) {
    const vite = /\bvite v?\d+\./i.test(output) && /\bbuilt in \d/i.test(output)
    record(manager, vite || /compiled successfully|compiled with \d+ warnings|build complete/i.test(output), ['npm','pnpm','yarn'])
    if (vite) record('vite', true)
  }
  if (/playwright/i.test(command) && /dashboard|bigscreen|大屏|看板/i.test(command + '\n' + output)) {
    record('dashboard', /\b[1-9]\d* passed\b/.test(output) && !/\b[1-9]\d* failed\b/.test(output))
  }
  if (/\bselect\s+(?:@@version|(?:sqlite_)?version\s*\(|banner\s+from\s+v\$version)/i.test(command)) {
    const dialects = [['MariaDB',/MariaDB/i],['MySQL',/MySQL/i],['PostgreSQL',/PostgreSQL/i],['SQL Server',/Microsoft SQL Server/i],['Oracle',/Oracle Database/i],['SQLite',/SQLite/i]]
    const engine = dialects.find(([,pattern])=>pattern.test(output))?.[0]
    if (engine) record(engine, /\d+\.\d+/.test(output))
    else if (/sqlite_version\s*\(/i.test(command)) record('SQLite', /\b3\.\d+\.\d+/.test(output))
    else if (/\bmysql(?:\.exe)?\b/i.test(command)) record('MySQL', /^\s*\d+\.\d+\.\d+/m.test(output))
  }
  if (/export|导出/i.test(command)) {
    for (const engine of ['FineReport','UReport','JasperReports']) {
      if (command.toLowerCase().includes(engine.toLowerCase())) record(engine, /(?:exported|导出成功)[^\r\n]*(?:size|bytes|大小)[ :=]+[1-9]/i.test(output))
    }
  }
}

export function collectEvidence(results, command, output, failed, candidates = new Set(), linked = {}) {
  failed = failed || failedOutput(output)
  developmentEvidence(results, command, output, failed, candidates)
  const wps = /\bkwps\.application/i.test(command) && /ExportAsFixedFormat|SaveAs/i.test(command)
  const wordCom = /\bword\.application\b/i.test(command) && /\bExportAsFixedFormat\b/i.test(command) && /\.pdf\b|\bpdf\b|,\s*17\b/i.test(command)
  const preview = linked.preview || /\b(?:fitz|pymupdf)\.open\s*\(/i.test(command) && /\.get_pixmap\(/.test(command)
  const docx = linked.docx || /\b(?:from|import) docx\b/.test(command) && /\bDocument\(/.test(command)
  const xlsx = linked.xlsx || /\bopenpyxl\b/.test(command) && /\bload_workbook\(/.test(command)
  const pptx = linked.pptx || /\bpptx\b/.test(command) && /\bPresentation\(/.test(command)
  for (const [key, detected] of Object.entries({wps, wordCom, preview, docx, xlsx, pptx})) if (detected) candidates.add(key)
  if (failed) {
    const missing = /ModuleNotFoundError: No module named ['"](docx|fitz|pymupdf|openpyxl|pptx)['"]/.exec(output)?.[1]
    if (missing) results.set(({fitz:'preview',pymupdf:'preview',openpyxl:'xlsx'})[missing] ?? missing, false)
    if (/kwps\.application/i.test(command) && /80040154|class not registered|没有注册类/i.test(output)) results.set('wps', false)
    if (/\bword\.application\b/i.test(command) && /80040154|class not registered|没有注册类/i.test(output)) results.set('wordCom', false)
    return
  }
  if (!output.trim()) return
  const pdfSize = /\bpdf\s+(?:exists[ :=]+true\s+)?(?:size|length)[ :=]+[1-9]\d*\b/i.test(output)
  const exported = /\bexported(?:\s+exists\s*=\s*true\b|\s*=\s*true\s+size\s*=\s*[1-9]|\s+length\s*:\s*[1-9])/i.test(output)
  const sizedExport = /\bexported[ :=]+true\s+(?:(?:size|length)[ :=]+)?[1-9]\d*\b/i.test(output)
  if (!/\b(?:(?:exists|exported)[ :=]+false|(?:length|size)[ :=]+0\b|exported[ :=]+true\s+0\b)/i.test(output)) {
    if (wps && (exported || pdfSize || sizedExport)) results.set('wps', true)
    if (wordCom && (pdfSize || sizedExport)) results.set('wordCom', true)
  }
  if (preview && /\bpages[= :]+[1-9]|(?:saved|rendered|已保存)[^\r\n]*\.png\b/i.test(output)) results.set('preview', true)
  if (!/\b(?:python(?:3|\.exe)?|spawnSync|execFileSync|py)\b/i.test(command)) return
  if (docx && /"open_ok"\s*:\s*true/i.test(output) && /"body_text_equal"\s*:\s*true/i.test(output)) results.set('docx',true)
  if (docx && (/\b(?:tables|paras|ok_open)[ :=]+(?:\d+|True)/i.test(output) || (/\.save\(/.test(command) && /\b(?:status[ :=]+)?0\s+(?:stdout\s+)?saved\b[^\r\n]*\.docx\b/i.test(output)))) results.set('docx', true)
  if (xlsx && /\bsheets?[ :=]+[1-9]/i.test(output)) results.set('xlsx', true)
  if (pptx && /\bslides?[ :=]+[1-9]/i.test(output)) results.set('pptx', true)
}

export function experienceText(keys) {
  const lines = ['# 项目经验（交付守卫自动生成，仅供参考）']
  let section
  for (const [key, , topic, description] of lessons) {
    if (!keys.has(key)) continue
    if (section !== topic) lines.push('', `## ${topic}`)
    section = topic
    lines.push(`- ${description}`)
  }
  return lines.join('\n') + '\n'
}

export function parseExperience(text) {
  const keys = new Set()
  if (!text) return keys
  const normalized = text.replaceAll('\r\n', '\n')
  for (const [key, , , description] of lessons) if (normalized.includes(`- ${description}\n`)) keys.add(key)
  return experienceText(keys) === normalized ? keys : null
}

export function hints(keys, request) {
  const formats = [['xlsx',/excel|xlsx/i],['pptx',/ppt|演示稿|幻灯片/i],['docx',/\b(?:docx|word)\b/i],['preview',/\bpdf\b/i]]
  const target = request.split(/转为|转换成|转成|整理成|导出为|生成|输出为/).at(-1)
  const explicit = new Set(formats.filter(([,pattern]) => pattern.test(target)).map(([key]) => key))
  if (explicit.size === 1 && explicit.has('docx') && keys.has('docx') && keys.has('preview') && (keys.has('wps') || keys.has('wordCom'))) {
    const exporter = keys.has('wordCom') && (!keys.has('wps') || /Word\.Application/i.test(request)) ? 'Word.Application COM' : 'WPS'
    return `候选路径：确认依赖可用，python-docx 制作并回读核对源内容。\n${exporter} 导出非空 PDF。\nPyMuPDF 分页预览，检查最终版分页、截断和重叠；步骤失败时仅替换失效环节并复验。`
  }
  const lower = request.toLowerCase()
  const named = new Set(lessons.filter(([key]) => lower.includes(key.toLowerCase())).map(([, , topic]) => topic))
  const priority = (key, pattern, topic) => {
    if (explicit.has(key)) return 6
    if (['docx','xlsx','pptx','preview','wps','wordCom','unpack'].includes(key) && explicit.size) {
      if (explicit.has('docx') && key === 'preview') return 3
      if (['wps','wordCom'].includes(key) && (explicit.has('docx') || explicit.has('preview') && word.test(request))) {
        const preferCom = keys.has('wordCom') && (!keys.has('wps') || /Word\.Application/i.test(request))
        return (key === 'wordCom') === preferCom ? 4 : 0
      }
      return 0
    }
    if (key === 'dashboard' && dashboardRequest.test(request)) return 5
    if (key === 'wrapper' && /mvnw|wrapper/i.test(request)) return 6
    if (key === 'gradle' && /maven|mvn/i.test(request)) return 0
    if (['wrapper','maven'].includes(key) && /gradle/i.test(request)) return 0
    if (['npm','pnpm','yarn','vite'].includes(key) && dashboardRequest.test(request)) return 2
    if (!pattern.test(request)) return 0
    if (lower.includes(key.toLowerCase())) return 5
    if (named.has(topic) && (topic === '数据库' || topic === '报表')) return 0
    return 3
  }
  return lessons.filter(([key]) => keys.has(key)).map(([key,pattern,topic,description]) => ({score:priority(key,pattern,topic),description}))
    .filter(item => item.score > 0).sort((left,right) => right.score - left.score)
    .slice(0, 3).map(item => item.description).join('\n')
}

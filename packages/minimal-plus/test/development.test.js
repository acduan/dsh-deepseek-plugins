import test from 'node:test'
import assert from 'node:assert/strict'
import { collectEvidence, hints, experienceText, parseExperience } from '../experience.js'
import { executionFailed } from '../execution.js'
import { guidance, documentRequest } from '../protocol.js'

test('转换资料的来源限制不依赖 Office 格式', () => {
  for (const task of ['整理会话成 Word','把 CSV 转为网页','导出 Markdown']) {
    assert.match(guidance(task),/指定来源.*不联网.*脱敏/)
  }
  assert.doesNotMatch(guidance('开发 Java 项目'),/不联网/)
})

test('错误优先，不把图片路径或 HTTP 200 当执行结果', () => {
  for (const text of ['Export failed: preview.png not found','status 1 stderr','[INFO] BUILD FAILURE','BUILD FAILED in 2s','ERROR 1064 (42000): syntax','ORA-00942: table','npm error code 1']) {
    assert.equal(executionFailed({isError:false},text,true),true,text)
    const evidence = new Map()
    collectEvidence(evidence,'fitz.open(file); page.get_pixmap()',`pages 3\n${text}`)
    assert.equal(evidence.has('preview'),false)
  }
  assert.equal(executionFailed({},'HTTP status 200',true),false)
  assert.equal(executionFailed({exitCode:2},'',true),true)
  assert.equal(executionFailed({},'Traceback (most recent call last):',false),false)
})

test('目标格式优先，不给 Excel 和 PPT 任务注入 Word 经验', () => {
  const keys = new Set(['docx','wps','preview','xlsx','pptx','unpack'])
  for (const request of ['整理成 Excel','将文档整理成 Excel','把 Word 转成 Excel']) {
    assert.match(hints(keys,request),/openpyxl/)
    assert.doesNotMatch(hints(keys,request),/docx|WPS|PyMuPDF/)
  }
  assert.match(hints(keys,'把幻灯片整理成 PPTX'),/^python-pptx/)
  assert.equal(documentRequest.test('帮我渲染分页预览'),true)
  assert.match(hints(keys,'帮我渲染分页预览'),/PyMuPDF/)
})

test('兼容开发场景：固定证据、项目经验序列化、主题匹配与隐私', () => {
  const results = new Map()
  const cases = [
    ['java -version','openjdk version "17.0.9"','java17','Java 后端','JDK'],
    ['./mvnw -pl api -am verify','[INFO] BUILD SUCCESS','wrapper','Maven 多模块','Wrapper'],
    ['mvn clean package','BUILD SUCCESS','maven','Maven 打包','Maven'],
    ['gradlew build','BUILD SUCCESSFUL in 2s','gradle','Gradle','Gradle'],
    ['pnpm run build','vite v5.4.1 building\n✓ built in 2s','pnpm','Vue 前端','pnpm'],
    ['npx playwright test dashboard.spec.ts','2 passed','dashboard','大屏布局','Playwright'],
    ['psql -c "select version()"','PostgreSQL 16.1','PostgreSQL','PostgreSQL 数据库','PostgreSQL'],
    ['select @@version','Microsoft SQL Server 2022 16.0','SQL Server','SQL Server','SQL Server'],
    ['mysql -e "select version()"','8.0.33','MySQL','MySQL 数据库','MySQL'],
    ['FineReport export','exported size=3200','FineReport','FineReport 报表','FineReport'],
    ['UReport export','导出成功 大小: 456','UReport','UReport 报表','UReport'],
    ['JasperReports export','exported bytes=567','JasperReports','JasperReports 报表','JasperReports'],
  ]
  for (const [command,output,key,request,expected] of cases) {
    collectEvidence(results,command,`${output}\nprivate_row`,false)
    assert.equal(results.get(key),true,key)
    assert.ok(hints(new Set([key]),request).includes(expected))
  }
  const keys = new Set([...results].filter(([,success])=>success).map(([key])=>key))
  const text = experienceText(keys)
  assert.deepEqual(parseExperience(text),keys)
  assert.doesNotMatch(text,/private_row|select |api/)
  assert.doesNotMatch(hints(keys,'MySQL 数据库'),/PostgreSQL|SQL Server/)
  assert.doesNotMatch(hints(keys,'UReport 报表'),/FineReport|JasperReports/)
  assert.match(hints(keys,'大屏展示'),/^大屏/)
  assert.doesNotMatch(hints(keys,'Maven 编译'),/Gradle/)
  assert.doesNotMatch(hints(keys,'Gradle 打包'),/Maven/)
})

test('专项提示按实际栈选择，保留数据保护和原件核验要求', () => {
  assert.doesNotMatch(guidance('Python 后端打包'),/JDK|Wrapper|真实页面/)
  assert.match(guidance('Java 多模块构建'),/Wrapper.*JDK/)
  assert.match(guidance('大屏刷新'),/截图不能证明刷新/)
  assert.match(guidance('FineReport 报表导出'),/原报表引擎/)
  const migration = guidance('PostgreSQL 数据迁移')
  assert.match(migration,/不要输出或记忆连接串、凭据和业务行/)
  assert.match(migration,/默认只读.*先征得用户同意.*备份及恢复.*禁止清空/)
  assert.match(migration,/事务回滚/)
  const document = guidance('整理成 Word 文档')
  assert.match(document,/单元格和链接关系.*分别断言/)
  const design = guidance('生成海报 poster.svg')
  assert.match(design,/按指定画布.*文字边界.*结构校验不等于已渲染/)
  assert.doesNotMatch(design,/锁文件|包管理器/)
  assert.doesNotMatch(guidance('开发网页加载 SVG 图标'),/指定画布/)
  assert.match(guidance('按地区汇总金额并输出报表'),/精确十进制.*断言使用相同精度/)
  assert.doesNotMatch(guidance('仅修改金额列标题文字'),/浮点/)
  assert.match(document,/回读成品.*批量渲染原件.*未完成须说明/)
  assert.doesNotMatch(document,/长脚本|执行模式|生成预算/)
})

test('混合失败结果不确认为大屏或报表成功，切换工具替换旧记录', () => {
  const results = new Map()
  collectEvidence(results,'npx playwright test dashboard.spec.ts','1 failed\n2 passed')
  collectEvidence(results,'FineReport export','exported size=450\nERROR: failed')
  assert.equal(results.size,0)
  collectEvidence(results,'java -version','openjdk version "17.0.9"')
  collectEvidence(results,'java -version','openjdk version "21.0.2"')
  assert.equal(results.get('java17'),false)
  assert.equal(results.get('java21'),true)
})

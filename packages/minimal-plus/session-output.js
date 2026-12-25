import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as zlib from 'node:zlib'

export function* events(buffer) {
  if (!zlib.zstdDecompressSync) throw new Error('需要支持 Zstd 的 Node.js')
  let remaining = 128 * 1024 * 1024
  for (let offset = 0; offset < buffer.length;) {
    const frame = zlib.zstdDecompressSync(buffer.subarray(offset),{info:true,maxOutputLength:remaining})
    if (!frame.engine.bytesWritten) throw new Error('会话帧不完整')
    offset += frame.engine.bytesWritten
    remaining -= frame.buffer.length
    for (const line of frame.buffer.toString('utf8').split('\n')) if (line.trim()) yield JSON.parse(line)
  }
}

export function sessionOutput(id, root = path.join(process.env.DSH_HOME || path.join(homedir(),'.dsh'),'sessions')) {
  if (!/^session-[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) throw new Error('会话 ID 格式无效')
  const base = realpathSync(root)
  const files = []
  for (const directory of readdirSync(base,{withFileTypes:true})) {
    if (!directory.isDirectory()) continue
    const folder = path.join(base,directory.name,id)
    if (!lstatSync(folder,{throwIfNoEntry:false})?.isDirectory()) continue
    const file = path.join(folder,'session.v4.jsonl.zstd')
    const stat = lstatSync(file,{throwIfNoEntry:false})
    if (stat?.isFile() && stat.size <= 32 * 1024 * 1024 && realpathSync(file) === file) files.push(file)
  }
  if (files.length !== 1) throw new Error('无法唯一定位可读的本地 v4 会话（上限 32 MiB）')
  const rows = events(readFileSync(files[0]))
  const header = rows.next().value
  if (header?.type !== 'session' || header.id !== id) throw new Error('会话标识不匹配')
  const replies = []
  for (const row of rows) {
    if (row.type !== 'assistant/message') continue
    const parts = row.data.message.content
    if (!Array.isArray(parts) || parts.some(part => part.type === 'tool-call')) continue
    const text = parts.filter(part => part.type === 'text').map(part => part.text).join('')
    if (text.trim()) replies.push(text)
  }
  if (!replies.length) throw new Error('未找到不含工具调用的可见答复')
  return replies.join('\n\n---\n\n')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const text = sessionOutput(process.argv[2])
    const offset = Number(process.argv[3] ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= text.length) throw new Error('起始位置无效')
    const end = offset + 24000
    console.log(text.slice(offset,end))
    if (end < text.length) console.log(`【未完，共 ${text.length} 字符；在会话 ID 后追加参数 ${end} 继续】`)
  } catch (error) {
    console.error(error instanceof SyntaxError ? '会话记录解析失败' : error.message)
    process.exitCode = 1
  }
}

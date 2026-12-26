import { readFileSync } from 'node:fs'
import { replayTurns } from '../review.js'

if (!process.argv[2]) throw new Error('请提供 session.v4.jsonl.zstd 路径')
for (const file of process.argv.slice(2)) {
  for (const row of replayTurns(readFileSync(file))) console.log(JSON.stringify(row))
}

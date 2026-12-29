import { documentRequest, isDevelopment } from './protocol.js'

const units = { 秒:1, 分钟:60, 分:60, 小时:3600 }

function messageText(content) {
  return Array.isArray(content) ? content.filter(part => !part?.type || part.type === 'text').map(part => part?.text).join('') : content
}

export function parseEstimate(content) {
  const text = messageText(content)
  if (typeof text !== 'string') return
  const match = text.slice(0,100).replace(/[＊*]/g,'').match(/^\s*预计[：:\s]*(\d+(?:\.\d+)?)\s*(秒|分钟?|小时)?\s*[-–—~～至到]\s*(\d+(?:\.\d+)?)\s*(秒|分钟?|小时)/)
  if (!match) return
  const low = Number(match[1]) * units[match[2] ?? match[4]]
  const high = Number(match[3]) * units[match[4]]
  if (low > 0 && low <= high && high <= 86400) return {low,high}
}

export function classifyTurn(clock, request) {
  if (!clock || clock.end != null || clock.category || !request) return
  clock.category = documentRequest.test(request) ? 'document' : isDevelopment(request) ? 'development' : 'general'
}

export function observeTime(clock, event) {
  if (!clock || clock.end != null) return
  if (event.type === 'turn/end') {
    clock.end = event.time ?? clock.last ?? Date.now()
    const data = event.data ?? {}
    const reason = `${data.reason?.kind ?? data.reason} ${data.status} ${data.stopReason}`
    if (data.error || /error|fail/i.test(reason)) clock.outcome = '执行失败'
    else if (data.cancelled || data.aborted || /cancel|abort|interrupt|user.stop|stopped/i.test(reason)) clock.outcome = '已停止'
    return
  }
  if (event.type !== 'assistant/message') return
  const text = messageText(event.data?.message?.content)
  if (typeof text !== 'string') return
  const line = text.slice(0,500).replace(/[＊*]/g,'')
  if (!clock.estimate) {
    clock.estimate = parseEstimate(line)
    return
  }
  const revision = line.match(/总时长调整为[：:\s]*(.+)/)
  if (!revision) return
  const total = parseEstimate(`预计 ${revision[1]}`)
  if (!total) return
  const used = Math.max(0,Math.round(((event.time ?? clock.last ?? Date.now()) - clock.start) / 1000))
  const remaining = parseEstimate(`预计 ${line.match(/剩余[约为：:\s]*(.+)/)?.[1]}`)
  const next = remaining ? {low:used + remaining.low,high:used + remaining.high} : total
  if (next.high > used) clock.revised = next
}

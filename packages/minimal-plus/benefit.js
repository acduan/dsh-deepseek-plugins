import { protocol } from './protocol.js'
import { usageReport } from './tokens.js'

export function newBenefit() {
  return {guardMs:0, reminders:0, chars:0, observed:0, policy:0, retries:0, engines:0, samples:0, avoidedMs:0, warnings:0, efficiency:0}
}

export function recordHit(cost, reason, enforce, failed) {
  if (!enforce) {
    cost.observed++
    return
  }
  if (reason === 'office') cost.engines++
  else if (reason !== 'repeat') cost.policy++
  else {
    cost.retries++
    if (failed && !failed.counted && failed.duration > 0) {
      failed.counted = true
      cost.samples++
      cost.avoidedMs += failed.duration
    }
  }
}

export function benefitReport(stats, usage) {
  const cost = stats.benefit
  const estimate = cost.samples ? `约 ${(cost.avoidedMs / 1000).toFixed(2)} 秒（${cost.samples} 组）` : '暂无可比样本'
  return [
    '极简+ · 成本与收益｜当前 Agent，加载后累计',
    `工具 ${stats.calls} 次，失败 ${stats.errors} 次；会话 Token：${usageReport(usage)}。`,
    `插件成本：工具前置检查 ${cost.guardMs.toFixed(2)} 毫秒；常驻协议 ${protocol.length} 字符，动态提示 ${cost.reminders} 次、${cost.chars} 字符。`,
    `实际拦截：重复验证失败 ${cost.retries} 次，转换引擎 ${cost.engines} 次，其他策略 ${cost.policy} 次。`,
    `仅观察 ${cost.observed} 次；重复操作提醒 ${cost.warnings} 次；效率提醒 ${cost.efficiency} 次。`,
    `潜在避免的重试用时：${estimate}。按同一失败组上次执行耗时计一次，不代表实际净节省。`,
  ].join('\n')
}

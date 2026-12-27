import { describe, expect, it } from 'vitest'
import { classifyChanges, focusLabel, type Focus } from '@/features/compare/classify'
import { diffText } from '@/features/compare/diff'
import { getLocale, setLocale } from '@/lib/i18n'

function compare(before: string, after: string, ignore = true) {
  return classifyChanges(before, after, diffText(before, after, ignore))
}

describe('contract focus labels', () => {
  it('identifies the changed digit, term and negation in both sample agreements', () => {
    const zh = '本项目含税服务费为人民币12,500元。\n甲方应在验收后30日内支付全部款项。\n甲方不得向第三方转让使用权。'
    const en = 'Total fee: USD 12,500.00 including tax.\nPayment is due within 30 days of delivery.\nThe client may not transfer the license.'
    const expected = [['amount'], ['date'], ['negation'], []]
    expect(compare(zh, zh.replace('12,', '18,').replace('30', '15').replace('不', '') + '\n转让前须书面通知乙方。')).toEqual(expected)
    expect(compare(en, en.replace('12,', '18,').replace('30', '15').replace('not ', '') + '\nWritten notice is required.')).toEqual(expected)
  })

  it.each<[Focus, string, string]>([
    ['amount', '壹万伍仟元整', '壹万捌仟元整'],
    ['amount', '🧾 总价：￥１２，５００．００', '🧾 总价：￥１２，５０６．００'],
    ['amount', '人民币 8 0 0 元', '人民币 9 0 0 元'],
    ['amount', '净额 35.7 万元', '净额 35.8 万元'],
    ['amount', 'Price: 1500.00', 'Price: 1550.00'],
    ['amount', '2,250 USD', '2,250 EUR'],
    ['amount', 'Pay $ 120', 'Pay 120'],
    ['amount', '价差 -300 元', '价差 +300 元'],
    ['amount', 'Credit: -$120', 'Credit: $120'],
    ['date', '2026年09月01日', '2026年10月01日'],
    ['date', '2026-02-01', '2027-02-01'],
    ['date', 'Due 12/24/2027', 'Due 12/24/2028'],
    ['date', 'Due June 23, 2027', 'Due June 23, 2028'],
    ['date', 'Due 8 July 2025', 'Due 8 July 2026'],
    ['date', '交货时间 9 月 2 号', '交货时间 9 月 7 号'],
    ['date', 'Expires in July 2025', 'Expires in July 2026'],
    ['date', '有效期限为十二个月', '有效期限为十一个月'],
    ['date', '验收后 10 个工作日内', '验收后 10 个自然日内'],
    ['date', 'in 30 business days', 'in 30 calendar days'],
    ['date', '12-month term', '16-month term'],
    ['date', 'within twenty days', 'within thirty days'],
    ['percent', '违约金率为百分之十二', '违约金率为百分之十五'],
    ['percent', '税率 6.8％', '税率 6.9％'],
    ['percent', '费率：3‰', '费率：3%'],
    ['percent', 'Fee 5 percent', 'Fee 9 percent'],
    ['percent', '调整幅度 -1.5%', '调整幅度 +1.5%'],
    ['percent', '12', '12%'],
    ['negation', '乙方有权终止合同', '乙方无权终止合同'],
    ['negation', '甲方允许', '甲方禁止'],
    ['negation', 'We can transfer', 'We cannot transfer'],
    ['negation', 'They don’t need approval', 'They do need approval'],
    ['negation', 'Transfer without notice', 'Transfer with notice'],
  ])('detects %s in %s → %s in either direction', (focus, before, after) => {
    for (const tags of [compare(before, after), compare(after, before)]) {
      expect(tags.length).toBeGreaterThan(0)
      for (const item of tags) expect(item).toEqual([focus])
    }
  })

  it('keeps a multi-topic clause in each relevant category once', () => {
    const clause = '签约后 5 日内不得支付超过人民币 1,000 元的款项，尾款为 20%。'
    expect(compare('', clause)).toEqual([['amount', 'date', 'percent', 'negation']])
    expect(compare(clause, '')).toEqual([['amount', 'date', 'percent', 'negation']])
  })

  it('ignores nearby unchanged terms, identifiers, version numbers, whitespace, and substrings', () => {
    const before = '甲方不得在 30 天内收取 20% 的佣金，服务费 10,000 元。'
    expect(compare(before, before.replace('甲方', '乙方').replace('佣金', '定金'))).toEqual([[], []])
    expect(compare('USD 201', 'USD  201', false)).toEqual([[]])
    expect(compare('协议编号 V1.21，电话 13800138000', '协议编号 V1.22，电话 13800138001')).toEqual([[], []])
    expect(compare('Notice No. 5', 'Notification No. 6').flat()).toEqual([])
    expect(compare('未来规划', '来年规划').flat()).toEqual([])
    expect(compare('相同', '相同')).toEqual([])
  })

  it('sweeps all positions in a document with many separate amount edits', () => {
    const count = 4096
    expect(compare('100元'.repeat(count), '200元'.repeat(count))).toEqual(Array(count).fill(['amount']))
    expect(compare('USD' + ' '.repeat(50_000) + 'A', 'USD B')).toEqual([[]])
  })

  it('reads localized labels at display time', () => {
    const original = getLocale()
    const tags: Focus[] = ['amount', 'date', 'percent', 'negation']
    try {
      setLocale('zh')
      expect(tags.map(focusLabel)).toEqual(['金额', '日期与期限', '百分比', '否定词'])
      setLocale('en')
      expect(tags.map(focusLabel)).toEqual(['Amount', 'Dates & terms', 'Percentage', 'Negation'])
    } finally {
      setLocale(original)
    }
  })
})

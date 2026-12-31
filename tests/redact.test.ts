import { describe, expect, it } from 'vitest'
import { detect, mergeMasks, scanRuns } from '../src/features/redact/detection'

describe('redaction', () => {
  it.each([
    ['phone', '联系：', '１３８１２３４５６７８'],
    ['phone', '电话 ', '+86 139-1234-5678'],
    ['phone', 'Tel ', '186 1234 5678'],
    ['phone', '手机：', '135O0678999'],
    ['identity', '身份证 ', '11010519491231002X'],
    ['identity', '', '110105 19491231 0023'],
    ['email', '电邮 ', 'test.person+jobs@example.co.uk'],
    ['email', 'Email: ', 'local @ mail . example . com'],
    ['email', '邮箱 ', 'demo(@example.com'],
    ['card', '银行卡号：', '6222 8888 8888 8888 888'],
    ['card', '账号：', '622288888888888888'],
    ['money', '价格 ', '￥12,000.00'],
    ['money', 'OCR ', '12, 345. 67'],
    ['money', '', '金额： 37,128.55 元'],
    ['money', '', '人民 币 500'],
    ['money', '款项为', '100万元'],
    ['money', '总计', '壹仟陆佰元整'],
    ['money', '', 'USD 12.50'],
    ['money', '', 'USD 1,234,567.00'],
    ['money', '', '₹12,34,567.00'],
    ['money', '', '₹1,50,000'],
    ['money', 'Total ', '₹ 2,50,000.50'],
    ['money', 'Total ', '12,34,567.00'],
    ['money', 'Gesamt ', '1.234,56 €'],
    ['money', 'Total ', '1\u202f234,56\u00a0€'],
    ['money', 'Totaal ', '€ 1.234,56'],
    ['money', 'Summe ', '1.234.567,89 EUR'],
    ['money', 'Fee ', '200,000 €'],
    ['money', 'Einzelpreis ', '1.012,50'],
    ['money', 'Einzelpreis ', '12,50'],
    ['money', '', '2024 EUR -500'],
    ['money', '', '2024 EUR: 500'],
    ['money', '', '2024 EUR 500,5'],
    ['money', '', '₹12,34, 567.00'],
    ['money', 'Total ', '12,34, 567.00'],
    ['money', '', '$1,00'],
  ])('classifies %s and preserves source offsets for %s%s', (kind, label, token) => {
    expect(detect(label + token + '。')).toEqual([{kind, start: label.length, end: label.length + token.length}])
  })

  it('keeps neighbouring euro amounts apart and leaves percentages and lists alone', () => {
    const row = '19,00 % 100,00 € 19,00 €'
    expect(detect(row).map(({ start, end }) => row.slice(start, end))).toEqual(['100,00 €', '19,00 €'])
    expect(detect('100,00 € 19,00 %')).toEqual([{ kind: 'money', start: 0, end: 8 }])
    expect(detect('2024 EUR 500')).toEqual([{ kind: 'money', start: 0, end: 12 }])
    expect(detect('金额100，15天')).toEqual([{ kind: 'money', start: 0, end: 5 }])
  })

  it('retains each independent match without matching dates and short numbers', () => {
    expect(detect('13812345678，a@b.cn，￥125，123456，2026-07-01').map((m) => m.kind))
      .toEqual(['phone', 'email', 'money'])
    expect(detect('12812345678 仅限 2026.01.01')).toEqual([])
  })

  it('joins split runs in a row, limits partial selections and pads the result', () => {
    const runs = [
      { text: '电话:138', x: 0, y: 10, w: 60, h: 10, advances: [0, 15, 30, 36, 44, 52, 60] },
      { text: '12345678', x: 61, y: 9, w: 64, h: 10 },
      { text: '12345678', x: 61, y: 24, w: 64, h: 10 },
    ]
    expect(scanRuns(runs)).toEqual([{kind: 'phone', x: 34, y: 7, w: 93, h: 15}])
    expect(scanRuns([runs[0], runs[2]])).toHaveLength(0)
  })

  it('projects rotated text and takes the union of the OCR and PDF masks', () => {
    const boxes = scanRuns([{ text: '13912345678', angle: Math.PI / 2, x: 50, y: -100, w: 90, h: 20 }])
    expect(boxes[0].x).toBeCloseTo(77)
    expect(boxes[0].y).toBeLessThanOrEqual(47)
    const merged = mergeMasks(boxes, [{kind: 'phone', x: 74, y: 45, w: 32, h: 101}])
    expect(merged).toEqual([{ kind:'phone', x: 74, y: 45, w: 32, h: 101 }])
  })
})

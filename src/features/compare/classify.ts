import { t } from '@/lib/i18n'
import type { Change } from './diff'

export type Focus = 'amount' | 'date' | 'percent' | 'negation'

export function focusLabel(focus: Focus) {
  switch (focus) {
    case 'amount': return t('金额', 'Amount')
    case 'date': return t('日期与期限', 'Dates & terms')
    case 'percent': return t('百分比', 'Percentage')
    case 'negation': return t('否定词', 'Negation')
  }
}

// Bound numeric runs so a long unbroken ID or a noisy OCR page cannot
// trigger unbounded backtracking. Every group in these fragments is noncapturing.
const digits = String.raw`(?:\d{1,3}(?: *, *\d{3}){1,6}|\d(?: ?\d){0,21})(?: *\. *\d{1,8})?`
const chinese = '[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億]{1,24}'
const number = '(?:' + digits + '|' + chinese + ')'
const signed = '(?:[+-] *)?' + number
const currency = String.raw`(?:人民 *币|美元|港元|欧元|英镑|日元|RMB|CNY|USD|EUR|GBP|HKD|JPY)`
const amountLabel = String.raw`(?:金额|总价|单价|总额|价款|租金|薪资|工资|服务费|费用|保证金|违约金|报价|\b(?:price|fee|salary|rent|amount))`
const month = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?`
const words = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)'

const rules: [Focus, RegExp][] = [
  ['amount', new RegExp('(?:[+-] *)?(?:[¥￥$€£]|' + currency + ') *(?:[:=] *)?' + signed + '(?: *[万亿千百])?', 'gi')],
  ['amount', new RegExp(signed + ' *(?:[万亿千百] *)?(?:元|圆|圓|[¥￥$€£]|' + currency + '|dollars?\\b|euros?\\b|pounds?\\b)(?:[零壹贰叁肆伍陆柒捌玖角分]{1,5})?', 'gi')],
  // A descriptive label gives context. Only its numeric value is money.
  ['amount', new RegExp(amountLabel + ' *(?:[:=为] *)?((?:[+-] *)?' + digits + ')(?!\\d|[.,]\\d| *(?:%|‰|天|日|年|个月|percent))', 'gi')],
  ['date', /(?<!\d)(?:\d{4} *[-./] *\d{1,2} *[-./] *\d{1,2}|\d{1,2} *[-./] *\d{1,2} *[-./] *\d{4})(?!\d)/g],
  ['date', /\d{1,2} *月 *\d{1,2} *号/g],
  ['date', new RegExp(number + ' *(?:个 *)?(?:工作日|自然日|日历日|交易日|日(?!元)|天|周|星期|月|季度|年|小时|分钟)', 'g')],
  ['date', new RegExp('\\b(?:' + digits + '|' + words + '(?:[- ]' + words + ')?)[- ]*(?:(?:business|calendar|working)[- ]+)?(?:days?|weeks?|months?|years?|hours?|minutes?)\\b', 'gi')],
  ['date', new RegExp('\\b(?:' + month + ' +(?:\\d{4}|\\d{1,2}(?:st|nd|rd|th)?(?:,? +\\d{4})?)|\\d{1,2}(?:st|nd|rd|th)? +' + month + ' +\\d{4})\\b', 'gi')],
  ['percent', new RegExp(signed + ' *(?:%|‰|‱|个百分点|percent(?:age points?)?\\b|per +cent\\b)', 'gi')],
  ['percent', new RegExp('(?:百|千|万) *分 *之 *' + number + '(?:点' + chinese + ')?', 'g')],
  ['negation', /不(?!动产)|无(?!锡)|未(?!来)|除非|非(?!常)|严禁|禁止|毋须|切勿|拒绝/g],
  ['negation', /\b(?:no(?!\.)|not|never|neither|nor|none|without|unless|cannot|forbid(?:den|s)?|prohibit(?:ed|s)?)\b|n['’]t\b/gi],
]

// One code unit in, one out. NFKC would shift offsets after ligatures.
function normalize(text: string) {
  return text.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[‐‑–—−]/g, '-').replace(/[\t\u00a0\u200b\u3000]/g, ' ')
}

// Sweep ordered UTF-16 ranges from diffText and the matching expressions in
// both documents. Never tag an unchanged number just because it is nearby.
export function classifyChanges(before: string, after: string, changes: Change[]): Focus[][] {
  if (!changes.length) return []
  const texts = [normalize(before), normalize(after)]
  const result = changes.map((): Focus[] => [])
  for (const [focus, pattern] of rules) {
    for (const side of [0, 1]) {
      const text = texts[side]
      const start = side ? 'b' : 'a'
      const end = side ? 'endB' : 'endA'
      let cursor = 0
      for (const match of text.matchAll(pattern)) {
        const right = match.index + match[0].length
        const left = right - (match[1] ?? match[0]).length
        while (cursor < changes.length && changes[cursor][end] <= left) cursor++
        if (cursor === changes.length) break
        for (let i = cursor; i < changes.length && changes[i][start] < right; i++) {
          const change = changes[i]
          if (change[start] === change[end] || result[i].includes(focus)) continue
          const overlap = text.slice(Math.max(left, change[start]), Math.min(right, change[end]))
          if (/\S/.test(overlap)) result[i].push(focus)
        }
      }
    }
  }
  return result
}

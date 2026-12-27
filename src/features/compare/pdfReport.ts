import { PDFDocument, PageSizes, StandardFonts, rgb } from 'pdf-lib'
import { getLocale } from '@/lib/i18n'
import { focusLabel, type Focus } from './classify'
import type { Change } from './diff'
import type { DocumentText } from './extract'
import { context, kind, labels, pageLabel, sides, sideTitle, span, visibleSpace, type Pair, type Side } from './report'

interface Options {
  files: Pair<File>
  docs: Pair<DocumentText>
  changes: Change[]
  focus: Focus[][]
  reviewed: ReadonlySet<number>
  ignore: boolean
  signal: AbortSignal
  progress: (completed: number) => void
}

// Layout uses PDF points. Rasterizing the content locally keeps both Chinese
// and English readable without depending on a PDF reader's installed CJK fonts.
const [width, height] = PageSizes.A4
const scale = 3
const margin = 36
const right = width - margin
const column = width / 2 - margin - 13
const top = 64
const bottom = height - 53
const caption = 56
const leading = 16
const capacity = (y: number) => Math.floor((bottom - y - caption - 10) / leading)
const maxLines = capacity(top)
const navy = '#152541', slate = '#52637e', blue = '#284fd4', border = '#d6deec'
const accents = ['#b21e41', '#00764d']
const washes = ['#ffe0e7', '#cff5e5']
const font = (size: number, bold = false) =>
  (bold ? 'bold ' : '') + size + 'px Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'

type Run = { text: string; changed: boolean; width: number }
type Line = Run[]
type Row = Pair<Line | undefined>

// Yield lines lazily. A replacement can span the entire document. Keep short
// words together, but allow unbroken identifiers and CJK text to wrap.
function* lines(ctx: CanvasRenderingContext2D, doc: DocumentText, change: Change, side: Side) {
  const [start, end] = span(change, side)
  const { before, value, after } = context(doc.text, start, end)
  const changed = value.trim() ? value : visibleSpace(value)
  let line: Line = []
  let used = 0
  for (const [i, source] of [before, changed, after].entries()) {
    const highlight = i === 1
    // An empty changed run reserves a narrow caret. Never insert a symbol
    // into the surrounding contract wording that could be read as a glyph.
    if (highlight && !source) {
      if (used + 5 > column) {
        yield line
        line = []
        used = 0
      }
      line.push({ text: '', changed: true, width: 5 })
      used += 5
      continue
    }
    const face = font(10.5, highlight)
    ctx.font = face
    for (const part of source.matchAll(/[A-Za-z0-9_$]+(?:[.,'-][A-Za-z0-9]+)*|\r\n|./gsu)) {
      const token = part[0]
      const newline = token === '\n' || token === '\r' || token === '\r\n'
      const word = newline ? '↵' : token === '\t' ? '⇥' : token
      const chunks = word.length > 60 || ctx.measureText(word).width > column ? word : [word]
      for (const chunk of chunks) {
        const advance = ctx.measureText(chunk).width
        if (line.length && used + advance > column) {
          yield line
          // Drawing a finished page can change the shared canvas state.
          ctx.font = face
          line = []
          used = 0
        }
        const last = line.at(-1)
        if (last?.changed === highlight) {
          last.text += chunk
          last.width += advance
        } else line.push({ text: chunk, changed: highlight, width: advance })
        used += advance
      }
      if (newline) {
        yield line
        ctx.font = face
        line = []
        used = 0
      }
    }
  }
  if (line.length) yield line
}

function* pairedLines(ctx: CanvasRenderingContext2D, docs: Pair<DocumentText>, change: Change): Generator<Row> {
  const a = lines(ctx, docs[0], change, 0)
  const b = lines(ctx, docs[1], change, 1)
  while (true) {
    const left = a.next(), right = b.next()
    if (left.done && right.done) return
    yield [left.done ? undefined : left.value, right.done ? undefined : right.value]
  }
}

export async function buildPdfReport({ files, docs, changes, focus, reviewed, ignore, signal, progress }: Options) {
  signal.throwIfAborted()
  // Freeze the report language, even if the UI switches languages mid-export.
  const zh = getLocale() === 'zh'
  const t = (cn: string, en: string) => zh ? cn : en
  const title = t('文字对比报告', 'Text comparison report')
  const names = sides.map(sideTitle)
  const kinds = labels()
  const tags = { amount: focusLabel('amount'), date: focusLabel('date'),
    percent: focusLabel('percent'), negation: focusLabel('negation') }
  const created = new Date().toLocaleDateString(zh ? 'zh-CN' : 'en-US', { year:'numeric', month:'short', day:'numeric' })
  const pdf = await PDFDocument.create()
  pdf.setTitle('LocalDoc · ' + title)
  pdf.setCreator('LocalDoc')
  pdf.setProducer('LocalDoc')
  pdf.setLanguage(zh ? 'zh-CN' : 'en')
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.scale(canvas.width / width, canvas.height / height)
  let y = top

  function text(value: string, x: number, baseline: number, size: number, color = navy, bold = false,
    limit = width, align: CanvasTextAlign = 'left') {
    ctx.font = font(size, bold)
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(value, x, baseline, limit)
  }
  function rect(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  function startPage() {
    rect(0, 0, width, height, '#ffffff')
    rect(margin, 28, 5, 17, blue)
    text('LocalDoc', margin + 11, 42, 14, blue, true)
    rect(margin + 87, 29, .7, 15, border)
    text(title, margin + 99, 42, 14, navy, true)
    text(created, right, 41, 9, slate, false, 110, 'right')
    rect(margin, bottom + 4, right - margin, .75, border)
    text(t('包含原文片段，请妥善保管。竖线标出另一侧增删文字的位置。',
      'Contains document excerpts. Handle with care. A caret marks an insertion or deletion.'),
    margin, height - 30, 8.5, slate)
    y = top
  }
  async function finishPage() {
    signal.throwIfAborted()
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(data => data ? resolve(data) : reject(new Error('PDF page encoding failed')), 'image/jpeg', .95)
    })
    signal.throwIfAborted()
    const image = await pdf.embedJpg(await blob.arrayBuffer())
    pdf.addPage(PageSizes.A4).drawImage(image, { width, height })
    progress(pdf.getPageCount())
    signal.throwIfAborted()
  }
  function overview() {
    const metrics = [
      [t('文字差异', 'Text changes'), changes.length, navy],
      [t('含重点标签', 'Flagged changes'), focus.filter(f => f.length).length, blue],
      [t('已复核', 'Reviewed'), reviewed.size, '#00764d'],
      [t('待复核', 'Pending'), changes.length - reviewed.size, '#98500b'],
    ] as const
    const cell = (right - margin) / metrics.length
    rect(margin, y, right - margin, 58, '#f2f6ff')
    metrics.forEach(([name, value, color], i) => {
      const x = margin + cell * i
      if (i) rect(x, y + 12, .65, 34, border)
      text(name, x + 14, y + 19, 9.5, slate)
      text(String(value), x + 14, y + 44, 19, color, true, cell - 24)
    })
    y += 79
    for (const side of sides) {
      const pages = docs[side].pages
      const ocr = pages.filter(p => p.method === 'ocr').length
      const mixed = pages.filter(p => p.mixed).length
      const empty = pages.filter(p => p.start === p.end).length
      const stats = pages.length + t(' 页', pages.length === 1 ? ' page' : ' pages') +
        '   ·   OCR ' + ocr + t('   ·   混排 ', '   ·   Mixed ') + mixed + t('   ·   无文字 ', '   ·   No text ') + empty
      text(names[side], margin, y, 9, accents[side], true)
      text(stats, right, y, 8.5, slate, false, 207, 'right')
      const name = Array.from(files[side].name)
      ctx.font = font(10, true)
      // Preserve both the stem and extension on unusually long file names.
      let value = name.join('')
      while (name.length > 4 && ctx.measureText(value).width > 254) {
        name.splice(Math.floor(name.length / 2), 2)
        const mid = Math.floor(name.length / 2)
        value = name.slice(0, mid).join('') + '…' + name.slice(mid).join('')
      }
      text(value, margin + 49, y, 10, navy, true, 254)
      y += 18
    }
    text((ignore ? t('已忽略空白与换行', 'Whitespace ignored') : t('包含空白与换行', 'Whitespace included')) +
      t('   ·   仅比较提取到的文字，请另行核对签章及版面。', '   ·   Extracted text only. Check signatures and layout separately.'),
    margin, y + 2, 9, slate)
    text(t('OCR 及规则标签可能有误，请对照原件逐项复核。', 'OCR and rule-based labels can be inaccurate. Check each change against the originals.'),
      margin, y + 16, 9, slate)
    y += 32
    if (!changes.length) {
      rect(margin, y, right - margin, .75, border)
      text(docs.some(doc => !doc.text.trim())
        ? t('未提取到可比文字', 'No comparable text extracted')
        : t('未发现文字差异', 'No text differences found'), margin, y + 32, 14, navy, true)
      text(t('这不代表两份文件完全相同，请结合画面差异复核。', 'This does not confirm the documents are identical. Review visual changes as well.'),
        margin, y + 52, 10, slate)
    }
  }
  function drawEntry(change: Change, index: number, rows: Row[], continuation: boolean) {
    const checked = reviewed.has(index)
    const label = focus[index].map(f => tags[f]).join('  /  ') || t('其他', 'Other')
    const number = String(index + 1).padStart(2, '0')
    rect(margin, y, right - margin, .75, border)
    text(number + '   ' + kinds[kind(change)] + (continuation ? t('（续）', ' (cont.)') : ''),
      margin, y + 19, 10.5, navy, true, 116)
    text(label, margin + 126, y + 19, 9.5, blue, true, 310)
    text(checked ? t('已复核', 'Reviewed') : t('待复核', 'Pending'),
      right, y + 19, 9, checked ? '#00764d' : '#98500b', true, 70, 'right')
    rect(width / 2, y + 29, .65, rows.length * leading + 20, border)
    for (const side of sides) {
      const x = side === 0 ? margin : right - column
      const pages = pageLabel(docs[side], ...span(change, side))
      const color = accents[side]
      text(names[side] + t('  ·  第 ' + pages + ' 页', '  ·  p. ' + pages), x, y + 38, 9, color, true)
      for (const [i, row] of rows.entries()) {
        let left = x
        const baseline = y + caption + i * leading
        for (const run of row[side] ?? []) {
          if (!run.text) {
            rect(left + 1.9, baseline - 10.2, 1.2, 12, color)
            rect(left + .5, baseline - 10.2, 4, 1, color)
            rect(left + .5, baseline + 1, 4, 1, color)
          } else {
            if (run.changed) rect(left - .7, baseline - 10.8, run.width + 1.4, 14, washes[side])
            text(run.text, left, baseline, 10.5, run.changed ? color : navy, run.changed, run.width)
          }
          left += run.width
        }
      }
    }
    y += caption + rows.length * leading + 10
  }

  try {
    startPage()
    overview()
    for (const [index, change] of changes.entries()) {
      // Keep an entry together when possible. Buffer only one page of rows,
      // then repeat the heading for each continuation of a large replacement.
      const lines = pairedLines(ctx, docs, change)
      const rows: Row[] = []
      let continuation = false
      while (true) {
        while (rows.length <= maxLines) {
          const row = lines.next()
          if (row.done) break
          rows.push(row.value)
        }
        if (!rows.length) break
        if (capacity(y) < rows.length && (rows.length <= maxLines || capacity(y) < 3)) {
          await finishPage()
          startPage()
        }
        drawEntry(change, index, rows.splice(0, capacity(y)), continuation)
        continuation = true
      }
    }
    await finishPage()
  } finally {
    canvas.width = canvas.height = 1
  }
  const face = await pdf.embedFont(StandardFonts.Helvetica)
  const pages = pdf.getPages()
  for (const [i, page] of pages.entries()) {
    const label = (i + 1) + ' / ' + pages.length
    page.drawText(label, { font: face, size: 9, x: right - face.widthOfTextAtSize(label, 9),
      y: 30, color: rgb(.32, .39, .49) })
  }
  signal.throwIfAborted()
  const bytes = await pdf.save()
  signal.throwIfAborted()
  return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' })
}

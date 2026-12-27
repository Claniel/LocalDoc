import { createRequire } from 'node:module'
import { PDFDocument, PageSizes } from 'pdf-lib'
import { afterEach, expect, it, vi } from 'vitest'
import { buildPdfReport } from '@/features/compare/pdfReport'
import type { DocumentText } from '@/features/compare/extract'
import { getLocale, setLocale } from '@/lib/i18n'

const original = getLocale()
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  setLocale(original)
})

function textPage(text: string): DocumentText {
  return { text, pages: [{ start: 0, end: text.length, method: 'text', runs: [], mixed: false }] }
}

function fixture(before: string, after: string) {
  const painted: string[][] = []
  const runs: string[] = []
  const ctx = {
    scale() {}, fillRect() {},
    measureText: (value: string) => ({ width: Array.from(value).length * 10 }),
    fillText: (value: string) => runs.push(value),
  }
  // Capture text operations instead of depending on host fonts. Use a single
  // transparent pixel for each page image, keeping PDF serialization real.
  const { PNG } = createRequire(import.meta.url)('pngjs')
  const pixel = PNG.sync.write({ width: 1, height: 1, data: Buffer.alloc(4) })
  vi.spyOn(PDFDocument.prototype, 'embedJpg').mockImplementation(function(this: PDFDocument) {
    return this.embedPng(pixel)
  })
  const canvas = {
    getContext: () => ctx,
    toBlob(cb: BlobCallback) {
      painted.push(runs.splice(0))
      cb(new Blob())
    },
  }
  vi.stubGlobal('document', { createElement: () => canvas })
  const controller = new AbortController()
  const progress = vi.fn()
  const options: Parameters<typeof buildPdfReport>[0] = {
    files: [new File([], 'one.pdf'), new File([], 'two.pdf')],
    docs: [textPage(before), textPage(after)],
    changes: [{ a: 0, b: 0, endA: before.length, endB: after.length }],
    focus: [['negation']], reviewed: new Set([0]), ignore: true,
    signal: controller.signal, progress,
  }
  return { painted, options, controller, progress }
}

it('continues long, uneven replacements without dropping text or splitting code points', async () => {
  const before = '测试文段🔵'.repeat(690)
  const after = 'LongIdentifier'.repeat(90)
  const { options, painted, progress } = fixture(before, after)
  const report = await buildPdfReport(options)
  expect(report.type).toBe('application/pdf')
  const pages = (await PDFDocument.load(await report.arrayBuffer())).getPages()
  expect(pages.length).toBeGreaterThan(2)
  expect(painted.length).toBe(pages.length)
  expect(progress.mock.calls).toEqual(pages.map((_, i) => [i + 1]))
  expect(pages[0].getSize()).toEqual({ width: PageSizes.A4[0], height: PageSizes.A4[1] })
  const fragments = painted.flat()
  expect(fragments.filter(s => /^[测试文段🔵]+$/u.test(s)).join('')).toBe(before)
  expect(fragments.filter(s => /^[LongIdentifier]+$/.test(s)).join('')).toBe(after)
  for (const page of painted.slice(1)) {
    expect(page).toContain('已复核')
    expect(page).toContain('否定词')
    expect(page.some(s => s.includes('（续）'))).toBe(true)
  }
})

it('reports an empty text layer distinctly from matching text', async () => {
  setLocale('en')
  const { options, painted } = fixture('', '')
  await buildPdfReport({ ...options, changes: [], focus: [], reviewed: new Set() })
  expect(painted).toHaveLength(1)
  expect(painted[0]).toContain('No comparable text extracted')
  expect(painted[0]).not.toContain('No text differences found')
})

it('honors cancellation after a page and does not finish the rest of the report', async () => {
  const { options, controller, painted } = fixture('原'.repeat(3500), '')
  await expect(buildPdfReport({ ...options, progress: () => controller.abort() })).rejects.toMatchObject({ name:'AbortError' })
  expect(painted).toHaveLength(1)
})

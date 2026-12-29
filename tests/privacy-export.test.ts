import { createRequire } from 'node:module'
import { unzipSync } from 'fflate'
import { PDFDocument, PDFName } from 'pdf-lib'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { exportPrivateCopies, type ExportItem } from '@/features/privacy/export'
import { openSource } from '@/features/redact/source'
import { exportRaster } from '@/features/redact/raster'

const { PNG } = createRequire(import.meta.url)('pngjs')
vi.mock('@/features/redact/source', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/redact/source')>(),
  openSource: vi.fn(),
}))

const mask = { kind: 'manual', x: 0, y: 0, w: 1, h: 1 } as const
const item = (name: string, count = 1, pages: ExportItem['pages'] = Array.from({length:count},()=>[])): ExportItem => ({
  file: new File(['private source data'], name), count, pages,
})
const setup = (anonymous = true) => {
  const controller = new AbortController()
  return { style: 'black' as const, anonymous, controller, signal: controller.signal, progress: vi.fn() }
}

// A two-pixel canvas lets us check which pages were actually painted. Keep PDF
// creation, PNG encoding, archive packing and unpacking real in the Node tests.
const painted: number[] = []
function canvas() {
  const data = Buffer.alloc(8, 255)
  const ctx = {
    save() {}, restore() {}, drawImage() {},
    fillRect(x: number, _y: number, w: number) {
      for (let i = x; i < x + w; i++) data.fill(0, i * 4, i * 4 + 3)
    },
  }
  return {
    width: 2, height: 1,
    getContext: () => ctx,
    toBlob(callback: BlobCallback) {
      painted.push(data[0])
      callback(new Blob([PNG.sync.write({ width: 2, height: 1, data })], { type: 'image/png' }))
    },
  } as unknown as HTMLCanvasElement
}
function source(count: number) {
  return {
    count, inspect: vi.fn(),
    render: vi.fn(async (index: number) => ({ canvas: canvas(), widthPt: 120 + index, heightPt: 45 })),
  }
}

beforeEach(() => {
  painted.length = 0
  vi.stubGlobal('document', { createElement: canvas })
  vi.mocked(openSource).mockReset().mockImplementation(async () => source(1))
  vi.spyOn(PDFDocument.prototype, 'embedJpg').mockImplementation(function(this: PDFDocument, bytes) {
    return this.embedPng(bytes)
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('rebuilds a single unmasked image as PNG instead of copying the input', async () => {
  const file = item('sensitive.webp')
  const { filename, blob } = await exportPrivateCopies([file], setup())
  expect(filename).toBe('LocalDoc-001.png')
  expect(blob.type).toBe('image/png')
  expect(blob).not.toBe(file.file)
  expect(PNG.sync.read(Buffer.from(await blob.arrayBuffer())).data).toEqual(Buffer.alloc(8, 255))
})

it('flattens every page into anonymous copies, strips PDF metadata and preserves page order', async () => {
  const options = setup()
  const pdf = source(2)
  vi.mocked(openSource).mockResolvedValueOnce(pdf).mockImplementationOnce(async () => {
    expect(vi.mocked(openSource).mock.calls[0][1].aborted).toBe(true)
    return source(1)
  })
  const { filename, blob } = await exportPrivateCopies([
    item('personal.PDF', 2, [[], [mask]]), item('private.jpg', 1, [[mask]]),
  ], options)
  expect(filename).toBe('LocalDoc-privacy.zip')
  expect(blob.type).toBe('application/zip')
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  expect(Object.keys(files)).toEqual(['LocalDoc-001.pdf', 'LocalDoc-002.png'])
  expect(PNG.sync.read(Buffer.from(files['LocalDoc-002.png'])).data).toEqual(Buffer.from([0,0,0,255,255,255,255,255]))
  const doc = await PDFDocument.load(files['LocalDoc-001.pdf'], { updateMetadata: false })
  expect(doc.context.trailerInfo.Info).toBeUndefined()
  expect(doc.catalog.has(PDFName.of('Metadata'))).toBe(false)
  expect(doc.catalog.has(PDFName.of('AcroForm'))).toBe(false)
  expect(doc.getPages().map(p => p.getWidth())).toEqual([120, 121])
  for (const page of doc.getPages()) expect(page.node.Annots()?.size() ?? 0).toBe(0)
  expect(pdf.render.mock.calls).toEqual([[0], [1]])
  expect(painted).toEqual([255, 0, 0])
  expect(options.progress.mock.calls).toEqual([[0, 0], [0, 1], [0, 2], [1, 0], [1, 1]])
  expect(vi.mocked(openSource).mock.calls.every(([, signal]) => signal.aborted)).toBe(true)
  expect(options.signal.aborted).toBe(false)
})

it('sanitizes names and deduplicates case-insensitive collisions after conversion', async () => {
  const output = await exportPrivateCopies(['A.jpg', 'a.png', '../客户.jpg', 'NUL.pdf'].map(name => item(name)), setup(false))
  const files = unzipSync(new Uint8Array(await output.blob.arrayBuffer()))
  expect(Object.keys(files)).toEqual(['A-clean.png', 'a-clean (2).png', '_客户-clean.png', '_NUL-clean.pdf'])
})

it('rejects empty selection and stops a batch at the first page-count mismatch', async () => {
  await expect(exportPrivateCopies([], setup())).rejects.toThrow()
  await expect(exportPrivateCopies([item('a.png'), item('b.pdf', 2), item('c.png')], setup()))
    .rejects.toMatchObject({ name: 'PrivacyExportError', index: 1 })
  expect(openSource).toHaveBeenCalledTimes(2)
  expect(vi.mocked(openSource).mock.calls.every(([, signal]) => signal.aborted)).toBe(true)
})

it('refuses to export when a page has no scan result', async () => {
  vi.mocked(openSource).mockResolvedValueOnce(source(2))
  await expect(exportPrivateCopies([item('partial.pdf',2,[[mask]])],setup()))
    .rejects.toMatchObject({ name:'PrivacyExportError', index:0 })
})

it('returns the index of an unreadable file without passing private details to callers', async () => {
  vi.mocked(openSource).mockRejectedValueOnce(new Error('private details'))
  await expect(exportPrivateCopies([item('bad.pdf'), item('a.png')], setup()))
    .rejects.toMatchObject({ name: 'PrivacyExportError', index: 0, message: 'Could not export file 1' })
  expect(openSource).toHaveBeenCalledTimes(1)
  expect(vi.mocked(openSource).mock.calls[0][1].aborted).toBe(true)
})

it('releases the current worker immediately on cancellation and never starts the next file', async () => {
  const options = setup()
  const pdf = source(2)
  vi.mocked(openSource).mockResolvedValueOnce(pdf)
  options.progress.mockImplementation((_index, done) => {
    if (done === 1) {
      options.controller.abort()
      expect(vi.mocked(openSource).mock.calls[0][1].aborted).toBe(true)
    }
  })
  await expect(exportPrivateCopies([item('a.pdf', 2), item('b.png')], options)).rejects.toMatchObject({ name:'AbortError' })
  expect(pdf.render).toHaveBeenCalledTimes(1)
  await expect(exportPrivateCopies([item('c.png')], options)).rejects.toMatchObject({ name:'AbortError' })
  expect(openSource).toHaveBeenCalledTimes(1)
})

it('exports only a selected PDF page under its stable anonymous number, without metadata', async () => {
  const original = source(2)
  vi.mocked(openSource).mockResolvedValueOnce(original)
  const { filename, blob } = await exportPrivateCopies([{...item('notes.pdf', 2, [[], [mask]]), id: 9}], {
    ...setup(), single: { format:'pdf-current', pageIndex:1, cleanOnly:false },
  })
  expect(filename).toBe('LocalDoc-009-p2.pdf')
  expect(original.render.mock.calls).toEqual([[1]])
  const pdf = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata:false })
  expect(pdf.getPages().map(page=>page.getWidth())).toEqual([121])
  expect(pdf.context.trailerInfo.Info).toBeUndefined()
  expect(painted).toEqual([0])
})

it('exports every page in a PNG archive with numbered names and the correct page-specific masks', async () => {
  vi.mocked(openSource).mockResolvedValueOnce(source(2))
  const { filename, blob } = await exportPrivateCopies([item('patient.pdf',2,[[mask],[]])], {
    ...setup(), single: { format:'png-all', pageIndex:1, cleanOnly:false },
  })
  expect(filename).toBe('LocalDoc-001.zip')
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  expect(Object.keys(files)).toEqual(['LocalDoc-001-p001.png','LocalDoc-001-p002.png'])
  expect(Object.values(files).map(bytes=>PNG.sync.read(Buffer.from(bytes)).data[0])).toEqual([0,255])
})

it('only uses the original stem when requested and omits masks during metadata cleanup', async () => {
  const original = item('sample.webp',1,[[mask]])
  const copy = await exportPrivateCopies([original], {
    ...setup(false), single: { format:'png', pageIndex:0, cleanOnly:false },
  })
  expect(copy.filename).toBe('sample-已脱敏.png')
  const clean = await exportPrivateCopies([original], {
    ...setup(), single: { format:'pdf', pageIndex:0, cleanOnly:true },
  })
  expect(clean.filename).toBe('LocalDoc-001.pdf')
  expect(painted).toEqual([0,255])
  const pdf = await PDFDocument.load(await clean.blob.arrayBuffer(), { updateMetadata:false })
  expect(pdf.context.trailerInfo.Info).toBeUndefined()
})

it('rejects invalid pages, unmasked current-page redactions and single-file options on a batch', async () => {
  const original = item('source.pdf',2,[[mask],[]])
  const single = { format:'png' as const, pageIndex:1, cleanOnly:false }
  vi.mocked(openSource).mockResolvedValue(source(2))
  for (const pageIndex of [-1,1,2]) {
    await expect(exportPrivateCopies([original], {...setup(),single:{...single,pageIndex}}))
      .rejects.toMatchObject({name:'PrivacyExportError',index:0})
  }
  await expect(exportPrivateCopies([original,original], {...setup(),single})).rejects.toThrow()
  expect(painted).toEqual([])
})

it('preserves existing creator and producer for watermark exports', async () => {
  const { blob } = await exportRaster({
    source: source(1), pageIndex: 0, format: 'pdf', stem: 'sample',
    overlay: vi.fn(), progress: vi.fn(), signal: new AbortController().signal,
  })
  const doc = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false })
  expect(doc.getCreator()).toBe('LocalDoc')
  expect(doc.getProducer()).toBe('LocalDoc')
})

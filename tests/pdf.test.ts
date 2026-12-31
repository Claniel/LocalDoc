import { describe, expect, it, vi } from 'vitest'
import { decodePDFRawStream, degrees, type PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFPage } from 'pdf-lib'
import { unzipSync } from 'fflate'
import { editPages, newPages, planExport } from '../src/features/pdf/pages'
import { exportDocuments } from '../src/features/pdf/export'
import { predictedStream } from './pdf-fixtures'

/** A white 1 x 1 JPEG. */
const whiteJpeg = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64')).buffer

describe('PDF page editing', () => {
  const pages = newPages(0, 6)
  it('keeps edited pages in their original files even after interleaving sources', () => {
    const [a, b, c] = newPages(0, 3)
    const [d, e] = newPages(2, 2)
    const turned = { ...c, turn: 90 }
    const edited = [e, turned, d, a]
    expect(planExport(edited, 'bySource', '').groups).toEqual([[turned, a], [e, d]])
    expect(planExport(edited, 'merge', '').groups).toEqual([edited])
    expect(planExport([b], 'bySource', '').groups).toEqual([[b]])
    expect(planExport([], 'bySource', '').error).toBeTruthy()
  })

  it('applies ranges to the current order and handles Chinese punctuation', () => {
    const reversed = [...pages].reverse()
    const { groups } = planExport(reversed, 'ranges', '１–２＋４， 3；5至6')
    expect(groups.map((group) => group.map((page) => page.index))).toEqual([[5, 4, 2], [3], [1, 0]])
    expect(planExport(pages, 'single', '').groups).toHaveLength(6)
  })

  it.each(['', '2-1', '2.0', '1,,2', '1+', '0', '-1', '1-7', '99999999999'])(
    'rejects invalid selection "%s"', (range) => {
      expect(planExport(pages, 'ranges', range).error).toBeTruthy()
    },
  )

  it('undo only reverses edits, preserving appended files', () => {
    const moved = editPages({ pages, undo: [] }, { type: 'move', from: '0:0', to: '0:5' })
    const rotated = editPages(moved, { type: 'rotate', id: '0:0' })
    const deleted = editPages(rotated, { type: 'delete', id: '0:1' })
    const added = editPages(deleted, { type: 'append', pages: newPages(1, 1) })
    const restored = editPages(added, { type: 'undo' })
    expect(added.pages).toHaveLength(6)
    expect(restored.pages[5]).toMatchObject({ id: '0:0', turn: 90 })
    expect(restored.pages[6].id).toBe('1:0')
    expect(pages[0].turn).toBe(0)
  })

  it('flips what is shown, and a second flip or an undo restores it', () => {
    const start = { pages, undo: [] }
    const turned = editPages(start, { type: 'rotate', id: '0:1' })
    const flipped = editPages(turned, { type: 'mirror', id: '0:1' })
    expect(flipped.pages[1]).toMatchObject({ turn: 90, mirror: true })
    expect(flipped.pages.filter((page) => page.mirror)).toHaveLength(1)
    expect(editPages(flipped, { type: 'mirror', id: '0:1' }).pages[1]).toMatchObject({ turn: 90, mirror: false })
    expect(editPages(flipped, { type: 'undo' }).pages).toEqual(turned.pages)
    // Clockwise on screen is counterclockwise under the mirror.
    expect(editPages(flipped, { type: 'rotate', id: '0:1' }).pages[1]).toMatchObject({ turn: 0, mirror: true })
  })

  it('forgets the image choice when the flip is taken back', () => {
    let state = editPages({ pages, undo: [] }, { type: 'mirror', id: '0:0' })
    state = editPages(state, { type: 'flatten', id: '0:0' })
    expect(state.pages[0]).toMatchObject({ mirror: true, flatten: true })
    state = editPages(state, { type: 'mirror', id: '0:0' })
    expect(state.pages[0]).toMatchObject({ mirror: false, flatten: false })
  })
})

async function source(widths: number[]) {
  const original = await PDFDocument.create()
  for (const width of widths) {
    original.addPage([width, 600]).setRotation(degrees(90))
  }
  return new File([Uint8Array.from(await original.save())], 'example.pdf')
}

describe('real PDF export', () => {
  it('preserves separate documents under safe, unique archive names', async () => {
    const names = ['a.pdf', 'A.PDF', 'a (2).pdf', '../合同.pdf', 'NUL.pdf', 'café.pdf', 'cafe\u0301.pdf']
    const files = await Promise.all(names.map(async (name, i) => new File([await source([100 + i])], name)))
    const { groups } = planExport(files.flatMap((_, i) => newPages(i, 1)), 'bySource', '')
    const zip = await exportDocuments(groups, i => files[i], undefined, () => {}, {
      mode: 'bySource', targetBytes: 100 * 1024,
    })
    const content = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    expect(Object.keys(content)).toEqual([
      'a.pdf', 'A (2).pdf', 'a (2) (2).pdf', '_合同.pdf', '_NUL.pdf', 'café.pdf', 'café (2).pdf',
    ])
    for (const [i, data] of Object.values(content).entries()) {
      expect(data).toEqual(new Uint8Array(await files[i].arrayBuffer()))
    }
  })

  it('interleaves sources, retaining page dimensions and original rotations', async () => {
    const files = [await source([100, 200]), await source([300])]
    const [a, b] = newPages(0, 2)
    const [c] = newPages(1, 1)
    const blob = await exportDocuments([[b, { ...c, turn: 270 }, a]], (i) => files[i], undefined, () => {})
    expect(blob.type).toBe('application/pdf')
    const output = await PDFDocument.load(await blob.arrayBuffer())
    expect(output.getPages().map((page) => [page.getWidth(), page.getRotation().angle])).toEqual([
      [200, 90], [300, 0], [100, 90],
    ])
  })

  it('zips each split document with the requested page counts', async () => {
    const file = await source([100, 200, 300])
    const pages = newPages(0, 3)
    const { groups } = planExport(pages, 'ranges', '3+1,2')
    const zip = await exportDocuments(groups, () => file, undefined, () => {})
    const content = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    expect(Object.keys(content)).toEqual(['LocalDoc-01.pdf', 'LocalDoc-02.pdf'])
    const first = await PDFDocument.load(content['LocalDoc-01.pdf'])
    const second = await PDFDocument.load(content['LocalDoc-02.pdf'])
    expect(first.getPages().map((page) => page.getWidth())).toEqual([300, 100])
    expect(second.getPageCount()).toBe(1)
  })

  function mirrored(page: PDFPage) {
    const form = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.lookup(PDFName.of('Mirrored'))
    if (!(form instanceof PDFRawStream)) return
    return {
      matrix: form.dict.lookup(PDFName.of('Matrix'))?.toString(),
      text: new TextDecoder('latin1').decode(decodePDFRawStream(form).decode()),
    }
  }

  it('mirrors about the visible box along the axis the reader sees', async () => {
    const doc = await PDFDocument.create()
    for (const angle of [0, 90, 180, 270]) {
      const page = doc.addPage([400, 600])
      page.setRotation(degrees(angle))
      page.setCropBox(100, 50, 200, 700)
      page.drawText('Selectable')
    }
    const file = new File([Uint8Array.from(await doc.save())], 'crop.pdf')
    const pages = newPages(0, 4).map((page) => ({ ...page, turn: 90, mirror: true }))
    const blob = await exportDocuments([pages], () => file, undefined, () => {})
    const output = (await PDFDocument.load(await blob.arrayBuffer())).getPages()
    // The visible box is x 100 to 300 and y 50 to 600.
    const across = '[ -1 0 0 1 400 0 ]'
    const down = '[ 1 0 0 -1 0 650 ]'
    expect(output.map((page) => mirrored(page)?.matrix)).toEqual([across, down, across, down])
    expect(output.map((page) => page.getRotation().angle)).toEqual([270, 0, 90, 180])
    for (const page of output) expect(mirrored(page)?.text).toContain('Tj')
  })

  it('mirrors about the same middle when the corners of the boxes are swapped', async () => {
    const doc = await PDFDocument.create()
    for (const [media, crop] of [[[0, 0, 400, 300], [220, 25, 20, 225]], [[400, 300, 0, 0], [20, 225, 220, 25]]]) {
      const page = doc.addPage()
      page.node.set(PDFName.of('MediaBox'), doc.context.obj(media))
      page.node.set(PDFName.of('CropBox'), doc.context.obj(crop))
      page.drawText('Selectable')
    }
    const file = new File([Uint8Array.from(await doc.save())], 'boxes.pdf')
    const pages = newPages(0, 2).map((page) => ({ ...page, mirror: true }))
    const blob = await exportDocuments([pages], () => file, undefined, () => {})
    for (const page of (await PDFDocument.load(await blob.arrayBuffer())).getPages()) {
      expect(mirrored(page)?.matrix).toBe('[ -1 0 0 1 240 0 ]')
      const form = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).lookup(PDFName.of('Mirrored')) as PDFRawStream
      expect(form.dict.lookup(PDFName.of('BBox'))?.toString()).toBe('[ 0 0 400 300 ]')
    }
  })

  /** One page whose content is split into streams with a PNG Up predictor. */
  async function predicted(...contents: string[]) {
    const doc = await PDFDocument.create()
    const page = doc.addPage([400, 300])
    page.node.set(PDFName.Contents, doc.context.obj(contents.map((text) => doc.context.register(predictedStream(doc, text)))))
    return new File([Uint8Array.from(await doc.save())], 'predictor.pdf')
  }

  it('keeps the encoded bytes and parameters of a single stream', async () => {
    const file = await predicted('1 0 0 rg 35 100 20 40 re f')
    const [page] = newPages(0, 1)
    const blob = await exportDocuments([[{ ...page, mirror: true }]], () => file, undefined, () => {})
    const [before, after] = await Promise.all([file, blob].map(async (data) => PDFDocument.load(await data.arrayBuffer())))
    const original = before.getPage(0).node.Contents() as PDFArray
    const form = after.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).lookup(PDFName.of('Mirrored')) as PDFRawStream
    expect(form.contents).toEqual((original.lookup(0) as PDFRawStream).contents)
    expect(form.dict.lookup(PDFName.of('DecodeParms'))?.toString()).toContain('/Predictor 12')
  })

  it('stops when streams cannot be joined faithfully, and exports the page as an image instead', async () => {
    const file = await predicted('1 0 0 rg', '35 100 20 40 re f')
    const page = { ...newPages(0, 1)[0], mirror: true }
    await expect(exportDocuments([[page]], () => file, undefined, () => {})).rejects.toThrow('PDF_FLIP_UNSUPPORTED:0:0')
    const flatten = vi.fn(async () => ({ bytes: whiteJpeg, width: 400, height: 300 }))
    const blob = await exportDocuments([[{ ...page, flatten: true }]], () => file, undefined, () => {}, { flatten })
    expect((await PDFDocument.load(await blob.arrayBuffer())).getPageCount()).toBe(1)
  })

  it('mirrors each copy of a page once and leaves other pages alone', async () => {
    const file = await source([100, 200])
    const [a, b] = newPages(0, 2)
    const flipped = { ...a, mirror: true }
    const blob = await exportDocuments([[flipped, b, flipped, a]], () => file, undefined, () => {})
    const output = (await PDFDocument.load(await blob.arrayBuffer())).getPages()
    expect(output.map((page) => mirrored(page)?.matrix)).toEqual([
      '[ 1 0 0 -1 0 600 ]', undefined, '[ 1 0 0 -1 0 600 ]', undefined,
    ])
    expect(mirrored(output[0])?.text).not.toContain('Mirrored')
  })

  it('never reuses the original file for a flipped page', async () => {
    const file = await source([100])
    const rasterize = vi.fn(async () => { throw new Error('Should not rasterize') })
    const limits = { targetBytes: 100 * 1024 }
    const [page] = newPages(0, 1)
    const flipped = await exportDocuments([[{ ...page, mirror: true }]], () => file, rasterize, () => {}, limits)
    expect(mirrored((await PDFDocument.load(await flipped.arrayBuffer())).getPage(0))).toBeTruthy()
    const restored = await exportDocuments([[{ ...page, mirror: false }]], () => file, rasterize, () => {}, limits)
    expect(new Uint8Array(await restored.arrayBuffer())).toEqual(new Uint8Array(await file.arrayBuffer()))
  })

  it('turns only the chosen flipped pages into images', async () => {
    const file = await source([100, 200, 300])
    const [a, b, c] = newPages(0, 3)
    const flatten = vi.fn(async () => ({ bytes: whiteJpeg, width: 600, height: 200 }))
    const done: number[] = []
    const pages = [{ ...a, mirror: true }, { ...b, mirror: true, flatten: true }, c]
    const blob = await exportDocuments([pages], () => file, undefined, (completed) => done.push(completed), { flatten })
    const output = await PDFDocument.load(await blob.arrayBuffer())
    expect(output.getPages().map((page) => page.getSize())).toEqual([
      { width: 100, height: 600 }, { width: 600, height: 200 }, { width: 300, height: 600 },
    ])
    expect(flatten).toHaveBeenCalledExactlyOnceWith(pages[1])
    expect(done.at(-1)).toBe(3)
  })
})

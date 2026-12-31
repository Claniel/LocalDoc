import {
  decodePDFRawStream, degrees, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFStream, type PDFPage,
} from 'pdf-lib'
import { Zip, ZipPassThrough } from 'fflate'
import { outputStem, uniqueFilename } from '@/lib/files'
import type { ExportMode, PageRef } from './pages'

export interface Raster {
  bytes: ArrayBuffer
  width: number
  height: number
}

type Rasterize = (page: PageRef, budget?: number) => Promise<Raster>

export type ReportProgress = (completed: number, total: number) => void

/** pdf-lib and fflate both return regular, non-shared byte arrays. */
function blobPart(bytes: Uint8Array): ArrayBuffer {
  if (bytes.buffer instanceof ArrayBuffer && !bytes.byteOffset && bytes.length === bytes.buffer.byteLength) {
    return bytes.buffer
  }
  return Uint8Array.from(bytes).buffer
}

/** pdf-lib inflates a stream but does not undo a predictor, so such bytes would be wrong. */
function hasPredictor(stream: PDFRawStream) {
  const parms = stream.dict.lookup(PDFName.of('DecodeParms'))
  const all = parms instanceof PDFArray ? Array.from({ length: parms.size() }, (_, i) => parms.lookup(i)) : [parms]
  return all.some((entry) => {
    const predictor = entry instanceof PDFDict ? entry.lookup(PDFName.of('Predictor')) : undefined
    return predictor instanceof PDFNumber && predictor.asNumber() > 1
  })
}

function decode(stream: PDFStream) {
  if (!(stream instanceof PDFRawStream) || hasPredictor(stream)) throw new Error('PDF_CONTENT_UNSUPPORTED')
  return decodePDFRawStream(stream).decode()
}

/**
 * The content of a page as one stream. A single stream keeps its encoded bytes and parameters.
 * Several are decoded and joined. A token never spans two of them, so a line break is safe.
 */
function pageContent(page: PDFPage) {
  const { context } = page.doc
  const contents = page.node.Contents()
  const streams = (contents instanceof PDFArray
    ? Array.from({ length: contents.size() }, (_, i) => contents.lookupMaybe(i, PDFStream))
    : [contents]).filter((stream) => stream !== undefined)
  if (streams.length === 1 && streams[0] instanceof PDFRawStream) {
    return PDFRawStream.of(streams[0].dict.clone(context), streams[0].contents)
  }
  const parts = streams.map(decode)
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0)).fill(10)
  let offset = 0
  for (const part of parts) {
    joined.set(part, offset)
    offset += part.length + 1
  }
  return context.flateStream(joined)
}

/** The corners of a box may be stored in any order. */
function edges({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  return {
    x: [Math.min(x, x + width), Math.max(x, x + width)],
    y: [Math.min(y, y + height), Math.max(y, y + height)],
  }
}

/**
 * Swap left and right of a copied page, as a viewer shows it with the page's own rotation.
 * The content moves into a form with a mirror matrix, so text stays text and images keep
 * their resolution. A plain matrix before the content would leave gradient fills behind.
 */
function mirrorPage(page: PDFPage) {
  const { context } = page.doc
  const media = edges(page.getMediaBox())
  const crop = edges(page.getCropBox())
  // Viewers show the part of the crop box that is inside the media box. Mirror about its middle.
  const ends = (axis: 'x' | 'y') => {
    const from = Math.max(media[axis][0], crop[axis][0])
    const to = Math.min(media[axis][1], crop[axis][1])
    return from < to ? from + to : media[axis][0] + media[axis][1]
  }
  const sideways = page.getRotation().angle % 180 !== 0
  const group = page.node.get(PDFName.of('Group'))
  const content = pageContent(page)
  const entries = context.obj({
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [media.x[0], media.y[0], media.x[1], media.y[1]],
    Matrix: sideways ? [1, 0, 0, -1, 0, ends('y')] : [-1, 0, 0, 1, ends('x'), 0],
    Resources: page.node.Resources() ?? {},
    ...(group && { Group: group }),
  })
  for (const [key, value] of entries.entries()) content.dict.set(key, value)
  const form = context.register(content)
  // Copies of one page share these objects, so replace them instead of editing them.
  page.node.set(PDFName.Contents, context.register(context.flateStream('/Mirrored Do')))
  page.node.set(PDFName.Resources, context.obj({ XObject: { Mirrored: form } }))
}

async function addImagePage(target: PDFDocument, { bytes, width, height }: Raster) {
  const image = await target.embedJpg(bytes)
  target.addPage([width, height]).drawImage(image, { width, height })
}

const asImage = (page: PageRef) => !!page.mirror && !!page.flatten

/** Copy pages from each source together so shared fonts and images are only copied once. */
async function copyPages(
  target: PDFDocument,
  pages: PageRef[],
  load: (source: number) => Promise<PDFDocument>,
  advance: (n: number) => void,
  flatten?: Rasterize,
) {
  const bySource = new Map<number, number[]>()
  pages.forEach((page, position) => {
    if (asImage(page)) return
    const positions = bySource.get(page.source)
    if (positions) positions.push(position)
    else bySource.set(page.source, [position])
  })
  const ordered = new Array<PDFPage>(pages.length)
  for (const [source, positions] of bySource) {
    const original = await load(source)
    const copied = await target.copyPages(original, positions.map((pos) => pages[pos].index))
    positions.forEach((position, i) => {
      const page = copied[i]
      const { turn, mirror } = pages[position]
      // A viewer turns the page after its content is mirrored, so the turn goes the other way.
      if (mirror) {
        try {
          mirrorPage(page)
        } catch {
          throw new Error(`PDF_FLIP_UNSUPPORTED:${pages[position].id}`)
        }
      }
      if (turn) page.setRotation(degrees((page.getRotation().angle + (mirror ? 360 - turn : turn)) % 360))
      ordered[position] = page
    })
    advance(positions.length)
  }
  for (const [position, ref] of pages.entries()) {
    if (!asImage(ref)) {
      target.addPage(ordered[position])
      continue
    }
    if (!flatten) throw new Error('PDF_FLATTEN_UNAVAILABLE')
    await addImagePage(target, await flatten(ref))
    advance(1)
  }
}

export async function exportDocuments(
  groups: PageRef[][],
  file: (source: number) => File,
  rasterize: Rasterize | undefined,
  progress: ReportProgress,
  { mode, targetBytes, signal, flatten }: { mode?: ExportMode; targetBytes?: number; signal?: AbortSignal; flatten?: Rasterize } = {},
): Promise<Blob> {
  const total = groups.reduce((sum, group) => sum + group.length, 0)
  let completed = 0
  const advance = (n: number) => {
    signal?.throwIfAborted()
    progress((completed += n), total)
  }
  // Splitting a single file into hundreds of PDFs must not re-parse it for each page.
  const cache = new Map<number, PDFDocument>()
  const load = async (source: number) => {
    const cached = cache.get(source)
    if (cached) return cached
    const original = await PDFDocument.load(await file(source).arrayBuffer(), { updateMetadata: false })
    cache.set(source, original)
    return original
  }
  const parts: Blob[] = []
  const zip = groups.length > 1 ? new Zip((error, chunk) => {
    if (error) throw error
    parts.push(new Blob([blobPart(chunk)]))
  }) : undefined

  const create = async () => {
    const output = await PDFDocument.create()
    output.setCreator('LocalDoc')
    output.setProducer('LocalDoc')
    return output
  }
  const encodeGroup = async (group: PageRef[]) => {
    signal?.throwIfAborted()
    if (!rasterize || targetBytes !== undefined) {
      // Try to keep text, vector shapes and the original page resolution.
      // Reusing a source is only safe for its entire unedited page sequence.
      const source = group[0].source
      if (targetBytes !== undefined && file(source).size <= targetBytes &&
          group.every((p, i) => p.source === source && p.index === i && !p.turn && !p.mirror) &&
          (await load(source)).getPageCount() === group.length) {
        advance(group.length)
        return new Uint8Array(await file(source).arrayBuffer())
      }
      const output = await create()
      await copyPages(output, group, load, targetBytes === undefined ? advance : () => signal?.throwIfAborted(), flatten)
      const data = await output.save({ useObjectStreams: true })
      if (!rasterize || targetBytes === undefined || data.length <= targetBytes) {
        if (targetBytes !== undefined) advance(group.length)
        return data
      }
    }
    const output = await create()
    // Leave room for the PDF catalog, image descriptors and page streams.
    // Unused JPEG bytes carry forward to the remaining pages. This estimate
    // never decides eligibility: check the serialized PDF before shipping it.
    let remaining = targetBytes === undefined ? undefined : targetBytes - 1024 - group.length * 460
    for (const [i, ref] of group.entries()) {
      signal?.throwIfAborted()
      const budget = remaining === undefined ? undefined : Math.max(1, Math.floor(remaining / (group.length - i)))
      const raster = await rasterize(ref, budget)
      if (remaining !== undefined) remaining -= raster.bytes.byteLength
      await addImagePage(output, raster)
      advance(1)
    }
    return output.save({ useObjectStreams: true })
  }
  const used = new Set<string>()
  for (const [index, group] of groups.entries()) {
    const data = await encodeGroup(group)
    signal?.throwIfAborted()
    if (targetBytes !== undefined && data.length > targetBytes) {
      throw new Error(`PDF_TARGET_EXCEEDED:${index + 1}:${data.length}`)
    }
    if (!zip) return new Blob([blobPart(data)], { type: 'application/pdf' })
    const suffix = String(index + 1).padStart(Math.max(2, String(groups.length).length), '0')
    const source = group[0].source
    // Each source occurs in exactly one group in per-file mode.
    if (mode === 'bySource') cache.delete(source)
    const name = mode === 'bySource'
      ? uniqueFilename(outputStem(file(source).name), '.pdf', used)
      : `LocalDoc-${suffix}.pdf`
    const entry = new ZipPassThrough(name)
    zip.add(entry)
    entry.push(data, true)
  }
  zip?.end()
  return new Blob(parts, { type: 'application/zip' })
}

import { getDocument, GlobalWorkerOptions, PDFWorker, type PDFDocumentProxy } from 'pdfjs-dist'
import { fitBitmap } from '@/lib/sizeTarget'
import type { Request } from './client'
import { exportDocuments, type ReportProgress } from './export'
import { Annotated, type PageRef } from './pages'

const offThread = typeof document === 'undefined'

// PDF.js uses the owner document to load fonts and allocate temporary canvases.
// Use the browser's worker equivalents. Unsupported DOM-only filters retry on the UI thread.
const workerDocument = offThread ? {
  fonts: (globalThis as unknown as DedicatedWorkerGlobalScope).fonts,
  createElement: (tag: string) => {
    if (tag !== 'canvas') throw new TypeError('DOM rendering required')
    return new OffscreenCanvas(1, 1)
  },
} as unknown as HTMLDocument : undefined

function jpeg(canvas: OffscreenCanvas | HTMLCanvasElement, quality: number): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/jpeg', quality })
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PDF_PAGE_ENCODING_FAILED')), 'image/jpeg', quality)
  })
}

/** Printed but never shown on screen, so a rendered image of the page leaves it out. */
function isPrintOnly(flags = 0) {
  // Annotation flags of the PDF specification, which PDF.js does not export.
  const invisible = 1, hidden = 2, print = 4, noView = 32
  return (flags & (invisible | hidden | print | noView)) === (print | noView)
}

export class PdfRuntime {
  private documents = new Map<number, PDFDocumentProxy>()
  private decoder?: PDFWorker
  private port?: Worker

  private async load(request: Request, source: number) {
    const cached = this.documents.get(source)
    if (cached) {
      this.documents.delete(source)
      this.documents.set(source, cached)
      return cached
    }
    if (this.documents.size >= 4) {
      const [first, doc] = this.documents.entries().next().value!
      this.documents.delete(first)
      await doc.destroy()
    }
    const portable = import.meta.env.MODE === 'portable'
    if (!this.decoder && (offThread || portable)) {
      this.port = new Worker(request.workerUrl, { type: portable ? 'classic' : 'module' })
      this.decoder = PDFWorker.create({ port: this.port })
    } else if (!this.decoder) {
      // The main-thread PDF.js loader can also handle WebViews without nested workers.
      GlobalWorkerOptions.workerSrc = request.workerUrl
      this.decoder = new PDFWorker()
    }
    const { assets, files } = request
    const task = getDocument({
      data: await files[source].arrayBuffer(),
      worker: this.decoder,
      ownerDocument: workerDocument,
      useWorkerFetch: true,
      useSystemFonts: !portable,
      cMapUrl: assets + 'cmaps/',
      standardFontDataUrl: assets + 'standard_fonts/',
      wasmUrl: assets + 'wasm/',
      isImageDecoderSupported: false,
    })
    try {
      const pdf = await task.promise
      if (!pdf.numPages) throw new Error('PDF_NO_PAGES')
      this.documents.set(source, pdf)
      return pdf
    } catch (error) {
      await task.destroy().catch(() => {})
      throw error
    }
  }

  private async render(request: Request, ref: PageRef, purpose: 'thumb' | 'preview' | 'compress' | 'flatten', budget?: number, signal?: AbortSignal) {
    const doc = await this.load(request, ref.source)
    const page = await doc.getPage(ref.index + 1)
    const rotation = (page.rotate + ref.turn) % 360
    const { width, height } = page.getViewport({ scale: 1, rotation })
    // A flattened page keeps 300 dpi up to A4, so a scan stays readable.
    const edge = { thumb: 420, preview: 1600, compress: 2000, flatten: 3508 }[purpose]
    const limit = { thumb: 8, preview: 8, compress: 1.6, flatten: 300 / 72 }[purpose]
    const scale = Math.min(limit, edge / Math.max(width, height))
    const viewport = page.getViewport({ scale, rotation })
    const canvas = offThread ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(viewport.width))
    canvas.height = Math.max(1, Math.ceil(viewport.height))
    try {
      await page.render({
        canvas: canvas as HTMLCanvasElement,
        viewport,
        background: '#fff',
        transform: ref.mirror ? [-1, 0, 0, 1, viewport.width, 0] : undefined,
      }).promise
      const blob = budget === undefined
        ? await jpeg(canvas, purpose === 'compress' ? 0.76 : 0.9)
        : (await fitBitmap(canvas, canvas.width, canvas.height, 'image/jpeg', budget, 560, signal)).blob
      return { blob, width, height }
    } finally {
      page.cleanup()
      canvas.width = canvas.height = 0
    }
  }

  async run(request: Request, report: ReportProgress = () => {}, signal?: AbortSignal) {
    const { job, files } = request
    if (job.kind === 'inspect') return (await this.load(request, job.source)).numPages
    if (job.kind === 'annotations') {
      const doc = await this.load(request, job.page.source)
      // The default intent leaves out what is only printed.
      const all = await (await doc.getPage(job.page.index + 1)).getAnnotations({ intent: 'any' })
      if (!all.length) return Annotated.none
      return all.some(({ annotationFlags }) => isPrintOnly(annotationFlags)) ? Annotated.printOnly : Annotated.shown
    }
    if (job.kind === 'thumbnail') return (await this.render(request, job.page, job.large ? 'preview' : 'thumb')).blob
    const raster = (purpose: 'compress' | 'flatten') => async (ref: PageRef, budget?: number) => {
      const { blob, width, height } = await this.render(request, ref, purpose, budget, signal)
      return { bytes: await blob.arrayBuffer(), width, height }
    }
    return exportDocuments(job.groups, (i) => files[i], job.compress ? raster('compress') : undefined, report, {
      mode: job.mode, targetBytes: job.targetBytes, signal, flatten: raster('flatten'),
    })
  }

  async dispose() {
    await Promise.allSettled(Array.from(this.documents.values(), (doc) => doc.destroy()))
    this.documents.clear()
    this.decoder?.destroy()
    this.port?.terminate()
  }
}

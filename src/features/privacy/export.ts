import { archiveImages } from '@/features/images/archive'
import type { Mask } from '@/features/redact/detection'
import { paint, type Style } from '@/features/redact/masks'
import { exportRaster } from '@/features/redact/raster'
import { isPdf, openSource } from '@/features/redact/source'
import { outputStem, uniqueFilename } from '@/lib/files'

export type ExportItem = { file: File; pages: Mask[][]; count: number; id?: number }
export const privateStem = (id:number) => 'LocalDoc-'+String(id).padStart(3,'0')
type Options = {
  style: Style
  anonymous: boolean
  signal: AbortSignal
  progress: (fileIndex: number, completedPages: number) => void
}

export class PrivacyExportError extends Error {
  constructor(readonly index: number) {
    super('Could not export file ' + (index + 1))
    this.name = 'PrivacyExportError'
  }
}

// Keep the lifetime of each PDF worker local to its own file. The source
// used for interactive review stays available after cancellation or failure.
async function exportItem({ file, pages, count }: ExportItem, index: number, stem: string,
  { signal, style, progress }: Options) {
  const lifetime = new AbortController()
  const close = () => lifetime.abort()
  signal.addEventListener('abort', close, { once: true })
  try {
    progress(index, 0)
    signal.throwIfAborted()
    const source = await openSource(file, lifetime.signal)
    signal.throwIfAborted()
    const pdf = isPdf(file)
    if (count < 1 || source.count !== count || pages.length !== count || (!pdf && count !== 1)
      || Array.from(pages).some(page => !Array.isArray(page))) {
      throw new PrivacyExportError(index)
    }
    const { blob } = await exportRaster({
      source, pageIndex: 0, format: pdf ? 'pdf' : 'png', stem, signal, omitMetadata: true,
      overlay: (ctx, page) => paint(ctx, pages[page], style),
      progress: completed => { if (!signal.aborted) progress(index, completed) },
    })
    signal.throwIfAborted()
    if (!blob.size) throw new PrivacyExportError(index)
    if (!pdf) progress(index, 1)
    return blob
  } catch {
    signal.throwIfAborted()
    throw new PrivacyExportError(index)
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}

// Rebuild every item, even when the user approved a metadata-only clean.
// Never fall back to the original file or download a partial archive.
export async function exportPrivateCopies(items: ExportItem[], options: Options) {
  const { signal, anonymous } = options
  signal.throwIfAborted()
  if (!items.length) throw new Error('No files selected')
  const used = new Set<string>()
  const outputs: { outputName: string; blob: Blob }[] = []
  for (const [index, item] of items.entries()) {
    const stem = anonymous ? privateStem(item.id ?? index+1) : outputStem(item.file.name) + '-clean'
    const outputName = uniqueFilename(stem, isPdf(item.file) ? '.pdf' : '.png', used)
    const blob = await exportItem(item, index, stem, options)
    signal.throwIfAborted()
    outputs.push({ outputName, blob })
  }
  if (outputs.length === 1) return { filename: outputs[0].outputName, blob: outputs[0].blob }
  const blob = await archiveImages(outputs, signal)
  signal.throwIfAborted()
  return { filename: 'LocalDoc-privacy.zip', blob }
}

import { archiveImages } from '@/features/images/archive'
import type { Mask } from '@/features/redact/detection'
import { paint, type Style } from '@/features/redact/masks'
import { exportRaster, outputs, type Output } from '@/features/redact/raster'
import { isPdf, openSource } from '@/features/redact/source'
import { outputStem, uniqueFilename } from '@/lib/files'
import { t } from '@/lib/i18n'

export type ExportItem = { file: File; pages: Mask[][]; count: number; id?: number }
export const privateStem = (id:number) => 'LocalDoc-'+String(id).padStart(3,'0')
type Options = {
  style: Style
  anonymous: boolean
  // Only a one-document workspace can change the output format and page range.
  // A batch with a single eligible file still uses its original output policy.
  single?: { format: Output; pageIndex: number; cleanOnly: boolean }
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
  { signal, style, progress, single }: Options) {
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
    const pageIndex = single?.pageIndex ?? 0
    const format = single?.format ?? (pdf ? 'pdf' : 'png')
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= count) throw new PrivacyExportError(index)
    if (single && !single.cleanOnly && !(outputs[format].all ? pages.some(page=>page.length) : pages[pageIndex].length)) {
      throw new PrivacyExportError(index)
    }
    const result = await exportRaster({
      source, pageIndex, format, stem, signal, omitMetadata: true,
      overlay: (ctx, page) => { if (!single?.cleanOnly) paint(ctx, pages[page], style) },
      progress: completed => { if (!signal.aborted) progress(index, completed) },
    })
    signal.throwIfAborted()
    if (!result.blob.size) throw new PrivacyExportError(index)
    if (format === 'png') progress(index, 1)
    return result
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
  const { signal, anonymous, single } = options
  signal.throwIfAborted()
  if (!items.length) throw new Error('No files selected')
  if (single && items.length !== 1) throw new Error('Unexpected export scope')
  const suffix = single && !single.cleanOnly ? t('-已脱敏','-redacted') : '-clean'
  const used = new Set<string>()
  const entries: { outputName: string; blob: Blob }[] = []
  for (const [index, item] of items.entries()) {
    const stem = anonymous ? privateStem(item.id ?? index+1) : outputStem(item.file.name) + suffix
    const result = await exportItem(item, index, stem, options)
    signal.throwIfAborted()
    if (items.length === 1) return result
    const outputName = uniqueFilename(stem, isPdf(item.file) ? '.pdf' : '.png', used)
    entries.push({ outputName, blob: result.blob })
  }
  const blob = await archiveImages(entries, signal)
  signal.throwIfAborted()
  return { filename: 'LocalDoc-privacy.zip', blob }
}

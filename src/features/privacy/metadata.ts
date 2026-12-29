import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Source } from '@/features/redact/source'
import { t } from '@/lib/i18n'
import { inspectImageMetadata } from './imageMetadata'

const labels = {
  author: ['作者', 'Author'],
  title: ['标题', 'Title'],
  subject: ['主题', 'Subject'],
  keywords: ['关键词', 'Keywords'],
  software: ['制作软件', 'Software'],
  dates: ['日期信息', 'Dates'],
  xmp: ['XMP 元数据', 'XMP metadata'],
  annotations: ['批注或链接', 'Annotations or links'],
  attachments: ['附件', 'Attachments'],
  forms: ['表单或签名', 'Forms or signatures'],
  exif: ['EXIF 信息', 'EXIF data'],
  gps: ['GPS 位置', 'GPS location'],
  device: ['设备信息', 'Device details'],
  comments: ['附加文本', 'Additional text'],
} as const

export type MetadataFlag = keyof typeof labels
export type MetadataResult = { flags: MetadataFlag[]; incomplete: boolean }

export function metadataLabel(flag: MetadataFlag) {
  const [zh, en] = labels[flag]
  return t(zh, en)
}

const infoFields: [string, MetadataFlag][] = [
  ['Author', 'author'], ['Title', 'title'], ['Subject', 'subject'], ['Keywords', 'keywords'],
  ['Creator', 'software'], ['Producer', 'software'], ['CreationDate', 'dates'], ['ModDate', 'dates'],
]

const xmpFields: [string, MetadataFlag][] = [
  ['dc:creator', 'author'], ['dc:title', 'title'], ['dc:description', 'subject'],
  ['dc:subject', 'keywords'], ['pdf:keywords', 'keywords'], ['pdf:producer', 'software'],
  ['xmp:creatortool', 'software'], ['xmp:createdate', 'dates'], ['xmp:modifydate', 'dates'],
  ['exif:gpslatitude', 'gps'], ['exif:gpslongitude', 'gps'], ['tiff:make', 'device'], ['tiff:model', 'device'],
]

function populated(value: unknown): boolean {
  return Array.isArray(value) ? value.some(populated) : typeof value === 'string' && !!value.trim()
}

// Return categories only. Do not put field values, comment text or attachment
// names in React state, history, downloads or error messages.
export async function inspectPdfMetadata(doc: PDFDocumentProxy, signal: AbortSignal): Promise<MetadataResult> {
  const flags = new Set<MetadataFlag>()
  let incomplete = false
  // A broken dictionary or annotation must not erase findings from other sections.
  async function check(read: () => Promise<void>) {
    signal.throwIfAborted()
    try {
      await read()
    } catch {
      incomplete = true
    }
    signal.throwIfAborted()
  }

  await check(async () => {
    const { info, metadata } = await doc.getMetadata()
    const fields = info as Record<string, unknown>
    for (const [field, flag] of infoFields) if (populated(fields[field])) flags.add(flag)
    if (fields.Custom && Object.keys(fields.Custom).length) flags.add('comments')
    if (fields.IsAcroFormPresent || fields.IsXFAPresent || fields.IsSignaturesPresent) flags.add('forms')
    if (metadata) {
      flags.add('xmp')
      for (const [field, flag] of xmpFields) if (populated(metadata.get(field))) flags.add(flag)
    }
  })

  for (let index = 1; index <= doc.numPages; index++) {
    await check(async () => {
      const page = await doc.getPage(index)
      try {
        signal.throwIfAborted()
        // Include hidden and non-printing annotations. A widget is a form
        // control, not a second, independent comment.
        for (const annotation of await page.getAnnotations({ intent: 'any' })) {
          if (annotation.subtype === 'Widget') flags.add('forms')
          else if (annotation.subtype === 'FileAttachment') flags.add('attachments')
          else flags.add('annotations')
        }
      } finally {
        page.cleanup()
      }
    })
    if (flags.has('annotations') && flags.has('attachments') && flags.has('forms')) break
  }
  if (!flags.has('attachments')) {
    await check(async () => {
      const files = await doc.getAttachments()
      if (files && Object.keys(files).length) flags.add('attachments')
    })
  }
  return { flags: [...flags], incomplete }
}

export async function inspectMetadata(file: File, source: Source, signal: AbortSignal): Promise<MetadataResult> {
  signal.throwIfAborted()
  try {
    const result = await (source.pdfPrivacy ? source.pdfPrivacy(signal) : inspectImageMetadata(file, signal))
    signal.throwIfAborted()
    return result
  } catch {
    signal.throwIfAborted()
    return { flags: [], incomplete: true }
  }
}

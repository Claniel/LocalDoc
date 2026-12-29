import { describe, expect, it, vi } from 'vitest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { inspectMetadata, inspectPdfMetadata, metadataLabel } from '@/features/privacy/metadata'
import { getLocale, setLocale } from '@/lib/i18n'

const source = { count: 1, render: vi.fn(), inspect: vi.fn() }
const inspect = (data: Buffer, signal = new AbortController().signal) =>
  inspectMetadata(new File([Uint8Array.from(data)], 'sample.jpg'), source, signal)

function exif(little: boolean) {
  const bytes = Buffer.alloc(100)
  const u16 = (at: number, value: number) => little ? bytes.writeUInt16LE(value, at) : bytes.writeUInt16BE(value, at)
  const u32 = (at: number, value: number) => little ? bytes.writeUInt32LE(value, at) : bytes.writeUInt32BE(value, at)
  bytes.write(little ? 'II' : 'MM')
  u16(2, 42)
  u32(4, 8)
  u16(8, 2)
  u16(10, 0x0110) // model
  u16(12, 2)
  u32(14, 7)
  u32(18, 80)
  bytes.write('device\0', 80)
  u16(22, 0x8825) // GPS directory
  u16(24, 4)
  u32(26, 1)
  u32(30, 38)
  u16(38, 1)
  u16(40, 2) // latitude
  u16(42, 5)
  u32(44, 3)
  u32(48, 56)
  for (let i = 56; i < 80; i += 4) u32(i, 1)
  return bytes
}

function jpg(marker:number, data: Buffer) {
  const header = Buffer.from([255, 216, 255, marker, 0, 0])
  header.writeUInt16BE(data.length + 2, 4)
  return Buffer.concat([header, data, Buffer.from([255, 217])])
}

function block(kind: string, data: Buffer, png = false) {
  const header = Buffer.alloc(8)
  header.write(kind, png ? 4 : 0)
  if (png) header.writeUInt32BE(data.length)
  else header.writeUInt32LE(data.length, 4)
  return Buffer.concat([header, data, Buffer.alloc(png ? 4 : data.length % 2)])
}

function webp(...chunks: Buffer[]) {
  const bytes = Buffer.concat([Buffer.from('RIFF    WEBP'), ...chunks])
  bytes.writeUInt32LE(bytes.length - 8, 4)
  return bytes
}

const png = (...chunks: Buffer[]) => Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'), ...chunks, block('IEND', Buffer.alloc(0), true),
])

describe('image privacy metadata', () => {
  it.each([true, false])('finds both camera and GPS entries using TIFF byte order %s', async little => {
    const data = jpg(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), exif(little)]))
    expect(await inspect(data)).toEqual({ flags: ['exif', 'device', 'gps'], incomplete: false })
  })

  it('distinguishes JPG comments from XMP and does not mistake pixels for metadata', async () => {
    const marker = Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta exif:GPSLatitude="1" />')
    expect((await inspect(jpg(0xe1, marker))).flags).toEqual(['xmp', 'gps'])
    expect((await inspect(jpg(0xfe, marker))).flags).toEqual(['comments'])
    expect(await inspect(jpg(0xdb, marker))).toEqual({ flags: [], incomplete: false })
  })

  it('skips large PNG pixel chunks and recognizes post-image textual and EXIF chunks', async () => {
    const data = png(block('IDAT', Buffer.alloc(3_000_000), true),
      block('tEXt', Buffer.from('Author\0not-for-display'), true),
      block('iTXt', Buffer.from('Comment\0\0\0\0\0private'), true),
      block('eXIf', exif(false), true))
    const file = new File([Uint8Array.from(data)], 'sample.png')
    const read = vi.spyOn(file, 'slice')
    const result = await inspectMetadata(file, source, new AbortController().signal)
    expect(result).toEqual({ flags: ['author', 'comments', 'exif', 'device', 'gps'], incomplete: false })
    expect(read.mock.calls.every(([at,end]) => end! - at! <= 8192)).toBe(true)
  })

  it('handles odd-sized RIFF chunks and raw EXIF, irrespective of file extension', async () => {
    const data = webp(block('VP8 ', Buffer.from('EXIF!')), block('EXIF', exif(true)),
      block('XMP ', Buffer.from('<dc:creator>sample</dc:creator>')))
    expect(await inspect(data)).toEqual({ flags: ['exif', 'device', 'gps', 'xmp', 'author'], incomplete: false })
  })

  it('keeps valid results if a TIFF pointer loops or a chunk is truncated', async () => {
    const cyclic = exif(true)
    cyclic.writeUInt32LE(8, 30)
    expect(await inspect(webp(block('EXIF', cyclic)))).toEqual({flags: ['exif','device'], incomplete:true})
    expect(await inspect(png(block('tEXt', Buffer.from('Title\0sample'), true)).subarray(0, -2)))
      .toEqual({flags:['title'], incomplete:true})
    expect(await inspect(Buffer.alloc(2))).toEqual({ flags: [], incomplete: true })
    expect((await inspect(webp(block('XMP ', Buffer.alloc(2_100_000))))).incomplete).toBe(true)
  })

  it('honors cancellation before reading a file', async () => {
    await expect(inspect(png(), AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
  })
})

function pdf(info: object, annotations: string[][], attachments: object | null = null) {
  const cleanup = vi.fn()
  const doc = {
    numPages: annotations.length,
    getMetadata: vi.fn(async () => ({ info, metadata: null })),
    getPage: vi.fn(async (index: number) => ({
      getAnnotations: async ({ intent }: { intent: string }) =>
        intent === 'any' ? annotations[index - 1].map(subtype => ({ subtype, contents: 'private' })) : [],
      cleanup,
    })),
    getAttachments: vi.fn(async () => attachments),
  }
  return { doc, proxy: doc as unknown as PDFDocumentProxy, cleanup }
}

describe('PDF privacy metadata', () => {
  it('uses the open PDF and only returns field categories, including later-page annotations', async () => {
    const { proxy, cleanup } = pdf({
      Author:'Alice', Title:'Client', Subject:'Confidential', Keywords:' ', Creator:'Acme', Producer:'Acme',
      ModDate:'D:20240101', CreationDate:'D:20230101', IsAcroFormPresent:true,
    }, [[], ['Text','Widget']], {'private.txt': { content: 'confidential' }})
    const pdfPrivacy = (signal: AbortSignal) => inspectPdfMetadata(proxy, signal)
    const result = await inspectMetadata(new File([], 'a.pdf'), { ...source, pdfPrivacy }, new AbortController().signal)
    expect(result).toEqual({flags:['author','title','subject','software','dates','forms','annotations','attachments'],incomplete:false})
    expect(cleanup).toHaveBeenCalledTimes(2)
  })

  it('detects XMP fields, widgets and inline attachments even without an Info author or file catalog', async () => {
    const { proxy, doc } = pdf({}, [['FileAttachment', 'Widget']])
    proxy.getMetadata = async () => ({
      info: {},
      metadata: { get: (key: string) => key === 'dc:creator' ? ['Alice'] : null },
    }) as unknown as Awaited<ReturnType<PDFDocumentProxy['getMetadata']>>
    expect(await inspectPdfMetadata(proxy, new AbortController().signal))
      .toEqual({flags:['xmp','author','attachments','forms'],incomplete:false})
    expect(doc.getAttachments).not.toHaveBeenCalled()
  })

  it('surfaces inspection failures without discarding the other findings', async () => {
    const { proxy, doc } = pdf({ Keywords: 'sample' }, [[], ['Link']])
    doc.getPage.mockRejectedValueOnce(new Error('broken'))
    expect(await inspectPdfMetadata(proxy, new AbortController().signal))
      .toEqual({ flags: ['keywords', 'annotations'], incomplete: true })
  })

  it('stops between calls to PDF.js', async () => {
    const controller = new AbortController()
    const { proxy, doc } = pdf({}, [[]])
    doc.getMetadata.mockImplementationOnce(async () => {
      controller.abort()
      return { info: {}, metadata: null }
    })
    await expect(inspectPdfMetadata(proxy, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(doc.getPage).not.toHaveBeenCalled()
  })

  it('translates labels at display time', () => {
    const locale = getLocale()
    try {
      setLocale('en')
      expect(metadataLabel('author')).toBe('Author')
      setLocale('zh')
      expect(metadataLabel('author')).toBe('作者')
    } finally {
      setLocale(locale)
    }
  })
})

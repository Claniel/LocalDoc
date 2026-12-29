import type { MetadataFlag, MetadataResult } from './metadata'

type Findings = Set<MetadataFlag>
const decoder = new TextDecoder()
const tag = (bytes: Uint8Array, offset: number, length: number) =>
  decoder.decode(bytes.subarray(offset, offset + length))
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

const fields = new Map<number, MetadataFlag>([
  [0x010e, 'subject'], [0x010f, 'device'], [0x0110, 'device'], [0x0131, 'software'],
  [0x0132, 'dates'], [0x013b, 'author'], [0x8298, 'author'], [0x9003, 'dates'], [0x9004, 'dates'],
  [0x927c, 'device'], [0x9286, 'comments'], [0x9c9b, 'title'], [0x9c9c, 'comments'],
  [0x9c9d, 'author'], [0x9c9e, 'keywords'], [0x9c9f, 'subject'], [0xa430, 'author'],
  [0xa431, 'device'], [0xa433, 'device'], [0xa434, 'device'], [0xa435, 'device'],
])

// EXIF stores classic TIFF directories. Validate each field's byte range
// without decoding its text, camera serial number or location.
function inspectExif(payload: Uint8Array, flags: Findings) {
  flags.add('exif')
  const bytes = tag(payload, 0, 6) === 'Exif\0\0' ? payload.subarray(6) : payload
  const order = tag(bytes, 0, 2)
  const little = order === 'II'
  if (!little && order !== 'MM') return false
  const data = view(bytes)
  const u16 = (at: number) => data.getUint16(at, little)
  const u32 = (at: number) => data.getUint32(at, little)
  if (bytes.length < 8 || u16(2) !== 42) return false
  const sizes = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4]
  const seen = new Set<number>()
  const queue = [{ offset: u32(4), gps: false }]
  let valid = true
  while (queue.length) {
    const { offset, gps } = queue.pop()!
    if (seen.size >= 16) return false
    if (offset < 8 || offset + 2 > bytes.length || seen.has(offset)) {
      valid = false
      continue
    }
    seen.add(offset)
    const count = u16(offset)
    const end = offset + 2 + count * 12
    if (count > 2048 || end + 4 > bytes.length) {
      valid = false
      continue
    }
    for (let at = offset + 2; at < end; at += 12) {
      const id = u16(at)
      const type = u16(at + 2)
      const size = sizes[type] * u32(at + 4)
      if (!size) continue
      const start = size <= 4 ? at + 8 : u32(at + 8)
      if (start < 8 || start + size > bytes.length) {
        valid = false
        continue
      }
      if (gps) {
        // A GPS version alone does not indicate a location.
        if ([2, 4, 6, 20, 22].includes(id)) flags.add('gps')
      } else if (id === 0x8769 || id === 0x8825) {
        if (size !== 4 || (type !== 4 && type !== 13)) valid = false
        else queue.push({ offset: u32(at + 8), gps: id === 0x8825 })
      } else {
        const flag = fields.get(id)
        if (flag && (type !== 2 || bytes[start] !== 0)) flags.add(flag)
      }
    }
    const next = u32(end)
    if (next) queue.push({ offset: next, gps: false })
  }
  return valid
}

function inspectXmp(bytes: Uint8Array, flags: Findings) {
  flags.add('xmp')
  // Look for standard element and attribute names. Never load linked data.
  const text = decoder.decode(bytes)
  if (/(?:<|\s)exif:GPS(?:Latitude|Longitude|Altitude)\b/i.test(text)) flags.add('gps')
  if (/(?:<|\s)tiff:(?:Make|Model)\b/i.test(text)) flags.add('device')
  if (/(?:<|\s)dc:creator\b/i.test(text)) flags.add('author')
}

const pngText = new Map<string, MetadataFlag>([
  ['title', 'title'], ['author', 'author'], ['subject', 'subject'], ['keywords', 'keywords'],
  ['software', 'software'], ['creation time', 'dates'], ['xml:com.adobe.xmp', 'xmp'],
])

function inspectPngText(kind: string, bytes: Uint8Array, flags: Findings) {
  const end = bytes.indexOf(0)
  if (end < 1 || end > 79 || end + 1 >= bytes.length) return false
  const keyword = tag(bytes, 0, end).toLowerCase()
  const flag = pngText.get(keyword) ?? 'comments'
  flags.add(flag)
  // Do not inflate zTXt or compressed iTXt. The keyword still identifies the block.
  if (flag === 'xmp' && (kind === 'tEXt' || (kind === 'iTXt' && bytes[end + 1] === 0))) {
    inspectXmp(bytes.subarray(end + 1), flags)
  }
  return true
}

// Read only chunk headers and selected metadata. Skip pixel data by offset,
// including large IDAT/VP8 chunks. Cap work on malformed or unusual containers
// and surface a partial result instead of treating a truncated scan as clean.
export async function inspectImageMetadata(file: File, signal: AbortSignal): Promise<MetadataResult> {
  const flags: Findings = new Set()
  let incomplete = false
  let budget = 2 * 1024 * 1024
  let base = 0
  let buffer = new Uint8Array()
  async function read(offset: number, length: number) {
    signal.throwIfAborted()
    if (offset < 0 || offset + length > file.size) throw new RangeError()
    if (offset < base || offset + length > base + buffer.length) {
      base = offset
      buffer = new Uint8Array(await file.slice(base, base + Math.max(8192, length)).arrayBuffer())
      signal.throwIfAborted()
      if (buffer.length < length) throw new RangeError()
    }
    return buffer.subarray(offset - base, offset - base + length)
  }

  async function scan() {
    const header = await read(0, Math.min(12, file.size))
    const jpeg = header[0] === 0xff && header[1] === 0xd8
    const png = header[0] === 0x89 && tag(header, 1, 7) === 'PNG\r\n\x1a\n'
    const webp = tag(header, 0, 4) === 'RIFF' && tag(header, 8, 4) === 'WEBP'
    if (!jpeg && !png && !webp) return false
    const limit = webp ? view(header).getUint32(4, true) + 8 : file.size
    if (limit !== file.size) incomplete = true
    let at = jpeg ? 2 : png ? 8 : 12
    for (let i = 0; i < 4096; i++) {
      if (webp && at === limit) return at > 12
      if (jpeg) {
        const prefix = await read(at, 2)
        if (prefix[0] !== 0xff) return false
        const marker = prefix[1]
        if (marker === 0xff) { at++; continue }
        if (marker === 0xda || marker === 0xd9) return true
        at += 2
        if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue
        const size = view(await read(at, 2)).getUint16(0)
        if (size < 2 || at + size > limit) return false
        if (marker === 0xfe && size > 2) flags.add('comments')
        if (marker === 0xe1) {
          budget -= size
          if (budget < 0) return false
          const data = await read(at + 2, size - 2)
          if (tag(data, 0, 6) === 'Exif\0\0') {
            if (!inspectExif(data, flags)) incomplete = true
          } else if (tag(data, 0, 40).startsWith('http://ns.adobe.com/x')) inspectXmp(data, flags)
        }
        at += size
        continue
      }
      const chunk = await read(at, 8)
      const kind = tag(chunk, png ? 4 : 0, 4)
      const size = view(chunk).getUint32(png ? 0 : 4, webp)
      const next = at + 8 + size + (png ? 4 : size % 2)
      if (next > limit || next > file.size) return false
      if (png && kind === 'IEND') return next === limit
      if (png && kind === 'tIME' && size === 7) flags.add('dates')
      const exif = kind === (png ? 'eXIf' : 'EXIF')
      const xmp = webp && kind === 'XMP '
      if (exif || xmp || (png && ['tEXt', 'iTXt', 'zTXt'].includes(kind))) {
        budget -= size
        if (budget < 0) return false
        const data = await read(at + 8, size)
        if (exif) {
          if (!inspectExif(data, flags)) incomplete = true
        } else if (xmp) inspectXmp(data, flags)
        else if (!inspectPngText(kind, data, flags)) incomplete = true
      }
      at = next
    }
    return false
  }

  try {
    if (!await scan()) incomplete = true
  } catch {
    signal.throwIfAborted()
    incomplete = true
  }
  return { flags: [...flags], incomplete }
}

import type { PDFDocument } from 'pdf-lib'

/** A deflated content stream with the PNG Up predictor, one byte per row. */
export function predictedStream(doc: PDFDocument, text: string) {
  const bytes = new TextEncoder().encode(text)
  const rows = new Uint8Array(bytes.length * 2)
  bytes.forEach((byte, i) => rows.set([2, byte - (bytes[i - 1] ?? 0)], i * 2))
  return doc.context.flateStream(rows, { DecodeParms: { Predictor: 12, Columns: 1 } })
}

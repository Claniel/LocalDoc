// tessdata_fast/jpn.traineddata at 88169441a5a6de8aa40939d709b3db1ab4270774.
// Check the uncompressed model so a local gzip copy works too.
const size = 2471260
const sha256 = '1f5de9236d2e85f5fdf4b3c500f2d4926f8d9449f28f5394472d9e8d83b91b4d'

export async function readJapaneseModel(file: Blob) {
  if (!file.size || file.size > size) throw new Error('Invalid model size')
  const [a, b] = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  let bytes: ArrayBuffer
  if (a === 0x1f && b === 0x8b) {
    let remaining = size
    const limit = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        remaining -= chunk.length
        if (remaining < 0) throw new Error('Model too large')
        controller.enqueue(chunk)
      },
    })
    bytes = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(limit)).arrayBuffer()
  } else {
    bytes = await file.arrayBuffer()
  }
  if (bytes.byteLength !== size) throw new Error('Incomplete model')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== sha256) throw new Error('Unexpected model')
  return new Uint8Array(bytes)
}

export async function japaneseWorker(signal: AbortSignal) {
  const { localAsset } = await import('@/features/redact/source')
  const response = await fetch(localAsset('/ocr/worker.min.js'), {signal})
  if (!response.ok) throw new Error('Missing OCR worker')
  const worker = await response.blob()
  signal.throwIfAborted()
  // Tesseract.js 6.0.1 loads {code, data} correctly but initializes with
  // data instead of code. Adapt only this worker's initialization message.
  // The model is passed as bytes by Tesseract, never as executable code.
  const init = `self.addEventListener('message', ({data}) => {
    if (data.action === 'initialize') data.payload.langs = 'jpn'
  });\n`
  return URL.createObjectURL(new Blob([init, worker], {type: 'text/javascript'}))
}

import { makeCanvas } from '@/features/redact/source'

// Limit the overlay and the two RGBA readbacks to about 36 MB in total.
const maxPixels = 3_000_000
const maxEdge = 2400
const tolerance = 20

function samplePair(a: HTMLCanvasElement, b: HTMLCanvasElement) {
  const w = Math.max(a.width, b.width)
  const h = Math.max(a.height, b.height)
  const scale = Math.min(1, maxEdge / Math.max(w, h), Math.sqrt(maxPixels / (w * h)))
  const width = Math.max(1, Math.floor(w * scale))
  const height = Math.max(1, Math.floor(h * scale))
  const overlay = makeCanvas(width, height)
  const ctx = overlay.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  function sample(canvas: HTMLCanvasElement) {
    // Normalize both pages to the same coordinates, composited on white paper.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(canvas, 0, 0, width, height)
    return ctx.getImageData(0, 0, width, height)
  }
  const result = sample(a)
  const other = sample(b).data
  // Allow small rounding differences between the rasterized sizes of the same page.
  const minAspect = Math.min(a.width * b.height, b.width * a.height)
  const maxAspect = Math.max(a.width * b.height, b.width * a.height)
  return { result, other, overlay, ctx, width, height, resized: minAspect < maxAspect * 0.995 }
}

function differentAt(pixels: Uint8ClampedArray, other: Uint8ClampedArray, i: number) {
  // Compare each channel so a change of ink color is visible even at equal luminance.
  return Math.abs(pixels[i] - other[i]) > tolerance
    || Math.abs(pixels[i + 1] - other[i + 1]) > tolerance
    || Math.abs(pixels[i + 2] - other[i + 2]) > tolerance
}

// Scan with the same resolution and threshold as the preview. Skip painting
// the halo and release the scratch surface before moving on to the next page.
export function measureVisual(a: HTMLCanvasElement, b: HTMLCanvasElement) {
  const { result, other, overlay, width, height, resized } = samplePair(a, b)
  overlay.width = overlay.height = 1
  let changed = 0
  for (let i = 0; i < result.data.length; i += 4) {
    if (differentAt(result.data, other, i)) changed++
  }
  return { ratio: changed / (width * height), resized }
}

export function compareVisual(a: HTMLCanvasElement, b: HTMLCanvasElement) {
  const { result, other, overlay, ctx, width, height, resized } = samplePair(a, b)
  const pixels = result.data
  const radius = Math.max(1, Math.round(Math.max(width, height) / 600))
  const horizontal = new Uint8Array(width * height)
  let changed = 0
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const i = (row + x) * 4
      const different = differentAt(pixels, other, i)
      pixels[i] = 232
      pixels[i + 1] = 18
      pixels[i + 2] = 142
      pixels[i + 3] = different ? 158 : 0
      if (different) {
        changed++
        horizontal.fill(1, row + Math.max(0, x - radius), row + Math.min(width, x + radius + 1))
      }
    }
  }
  // Add a lighter halo around fine strokes without inflating the measured percentage.
  if (changed && changed < width * height) {
    for (let y = 0; y < height; y++) {
      const top = Math.max(0, y - radius)
      const bottom = Math.min(height - 1, y + radius)
      for (let x = 0; x < width; x++) {
        if (!horizontal[y * width + x]) continue
        for (let row = top; row <= bottom; row++) pixels[(row * width + x) * 4 + 3] ||= 78
      }
    }
  }
  ctx.putImageData(result, 0, 0)
  return { overlay, ratio: changed / (width * height), resized }
}

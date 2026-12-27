import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Source } from '@/features/redact/source'
import { compareVisual } from '@/features/compare/visual'
import { findingPages, scanVisualPages, type VisualScan } from '@/features/compare/visualScan'

// The scan should use exactly the same pixel threshold as the visible overlay.
function sheet(width = 10, height = 10, change = 0) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255)
  pixels[1] -= change
  return { width, height, pixels } as unknown as HTMLCanvasElement
}

function input(...pages: (HTMLCanvasElement | undefined)[]): Source {
  return {
    count: pages.length,
    render: vi.fn(async index => {
      const canvas = pages[index]
      if (!canvas) throw new Error('Unreadable page')
      return { canvas, widthPt: canvas.width, heightPt: canvas.height }
    }),
    inspect: vi.fn(),
  }
}

beforeEach(() => {
  let data: Uint8ClampedArray
  const ctx = {
    fillRect() {},
    drawImage(source: { pixels: Uint8ClampedArray }, x: number, y: number, w: number, h: number) {
      data = source.pixels.length === w * h * 4 ? source.pixels.slice() : new Uint8ClampedArray(w * h * 4).fill(255)
    },
    getImageData: () => ({ data }),
    putImageData() {},
  }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) })
})
afterEach(() => vi.unstubAllGlobals())

const initial: VisualScan = { checked: 0, failed: 0, findings: [] }

it('skips noise, retains a tiny pixel edit and reports a changed page shape', async () => {
  const white = sheet(300, 300)
  const revised = sheet(300, 300, 21)
  const progress: VisualScan[] = []
  await scanVisualPages([
    input(white, white, sheet()), input(sheet(300, 300, 20), revised, sheet(10, 20)),
  ], new AbortController().signal, initial, value => progress.push(value))
  expect(progress.map(item => item.checked)).toEqual([1, 2, 3])
  expect(progress[0].findings).toHaveLength(0)
  expect(progress[2].findings).toEqual([
    { index: 1, kind: 'changed', ratio: 1 / 90_000, resized: false },
    { index: 2, kind: 'changed', ratio: 0, resized: true },
  ])
  expect(progress[2].findings[0]).toMatchObject({ ratio: compareVisual(white, revised).ratio })
  expect([white.width, revised.height]).toEqual([300, 300])
})

it('keeps unreadable pages separate from changed pages and handles either side missing', async () => {
  const white = sheet()
  const original = input(undefined, white)
  const revision = input(white, sheet(10, 10, 255), white, white)
  for (const swapped of [false, true]) {
    const snapshots: VisualScan[] = []
    await scanVisualPages(swapped ? [revision, original] : [original, revision],
      new AbortController().signal, initial, value => snapshots.push(value))
    const scan = snapshots.at(-1)!
    expect(scan.checked).toBe(4)
    expect(scan.failed).toBe(1)
    const only = swapped ? 'original' : 'revision'
    expect(scan.findings.map(item => item.kind)).toEqual(['failed', 'changed', only, only])
    expect(scan.findings.map(findingPages)).toEqual([
      [0, 0], [1, 1], swapped ? [2, -1] : [-1, 2], swapped ? [3, -1] : [-1, 3],
    ])
  }
  expect(original.render).toHaveBeenCalledTimes(4)
  expect(revision.render).not.toHaveBeenCalledWith(2)
})

it('resumes on the next pair after stopping without re-reading completed pages', async () => {
  const controller = new AbortController()
  const white = sheet()
  const changed = sheet(10, 10, 100)
  const a = input(white, white, white), b = input(changed, white, changed)
  let latest = initial
  await expect(scanVisualPages([a, b], controller.signal, initial, next => {
    latest = next
    controller.abort()
  })).rejects.toMatchObject({ name: 'AbortError' })
  expect(latest.checked).toBe(1)
  await scanVisualPages([a, b], new AbortController().signal, latest, next => { latest = next })
  expect(latest.checked).toBe(3)
  expect(latest.findings.map(row => row.index)).toEqual([0, 2])
  expect(a.render).toHaveBeenCalledTimes(3)
})

it('ignores a render completed after cancellation', async () => {
  const controller = new AbortController()
  const white = sheet()
  const a = input(white), b = input(white)
  const publish = vi.fn()
  vi.mocked(a.render).mockImplementationOnce(async () => {
    controller.abort()
    return { canvas: white, widthPt: 10, heightPt: 10 }
  })
  await expect(scanVisualPages([a, b], controller.signal, initial, publish)).rejects.toMatchObject({ name: 'AbortError' })
  expect(b.render).not.toHaveBeenCalled()
  expect(publish).not.toHaveBeenCalled()
})

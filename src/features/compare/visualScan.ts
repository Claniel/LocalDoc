import type { Source } from '@/features/redact/source'
import type { Pair } from './report'
import { measureVisual } from './visual'

export type VisualFinding = { index: number } & (
  | { kind: 'changed'; ratio: number; resized: boolean }
  | { kind: 'original' | 'revision' | 'failed' }
)

export type VisualScan = {
  checked: number
  failed: number
  findings: VisualFinding[]
}

export function findingPages({ kind, index }: VisualFinding): Pair<number> {
  return [kind === 'revision' ? -1 : index, kind === 'original' ? -1 : index]
}

async function inspectPair(sources: Pair<Source>, index: number, signal: AbortSignal): Promise<VisualFinding | undefined> {
  try {
    // An image source can return the same canvas to OCR and the live preview.
    // Never clear or resize it, and never retain either canvas in scan results.
    const a = await sources[0].render(index)
    signal.throwIfAborted()
    const b = await sources[1].render(index)
    signal.throwIfAborted()
    const { ratio, resized } = measureVisual(a.canvas, b.canvas)
    if (ratio > 0 || resized) return { index, kind: 'changed', ratio, resized }
  } catch {
    signal.throwIfAborted()
    return { index, kind: 'failed' }
  }
}

// Compare by page number. In particular, a trailing page is unpaired, not
// evidence that a specific clause was inserted or deleted at that position.
export async function scanVisualPages(
  sources: Pair<Source>, signal: AbortSignal, start: VisualScan, publish: (scan: VisualScan) => void,
) {
  const [a, b] = sources
  const paired = Math.min(a.count, b.count)
  const total = Math.max(a.count, b.count)
  let { checked, failed, findings } = start
  signal.throwIfAborted()
  while (checked < paired) {
    // Leave time between page pairs for navigation, paints and cancellation.
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    signal.throwIfAborted()
    const finding = await inspectPair(sources, checked, signal)
    signal.throwIfAborted()
    if (finding) findings = [...findings, finding]
    if (finding?.kind === 'failed') failed++
    checked++
    publish({ checked, failed, findings })
  }
  signal.throwIfAborted()
  if (checked < total) {
    const kind = a.count > b.count ? 'original' : 'revision'
    const trailing = Array.from({ length: total - checked }, (_, offset): VisualFinding =>
      ({ kind, index: checked + offset }))
    publish({ checked: total, failed, findings: findings.concat(trailing) })
  }
}

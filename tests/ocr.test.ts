import { describe, expect, it, vi } from 'vitest'
import { gzipSync } from 'node:zlib'
import * as japanese from '@/features/ocr/japanese'
import { extractPages, plainText, type Results } from '@/features/ocr/extract'
import type { Source } from '@/features/redact/source'

vi.mock('@/features/redact/ocr', () => ({
  runOcr: async (_doc: Source, queue: number[], signal: AbortSignal, output: { report: (page: number, text: string) => void }) => {
    for (const index of queue) {
      signal.throwIfAborted()
      output.report(index, 'scan ' + (index + 1))
    }
  },
}))

function documentWithText(readText: NonNullable<Source['readText']>): Source {
  return { count: 3, readText, render: vi.fn(), inspect: vi.fn() }
}

describe('text extraction', () => {
  it('does not load an OCR worker when all pages have PDF text', async () => {
    const doc = documentWithText(async () => 'text')
    const report = vi.fn()
    const worker = vi.spyOn(japanese, 'japaneseWorker').mockResolvedValue('blob:test')
    try {
      await extractPages(doc, true, new AbortController().signal, report, vi.fn(), new Uint8Array([1]))
      expect(report).toHaveBeenCalledTimes(3)
      expect(worker).not.toHaveBeenCalled()
    } finally {
      worker.mockRestore()
    }
  })

  it('releases the local worker URL even when a scan stops early', async () => {
    const worker = vi.spyOn(japanese, 'japaneseWorker').mockResolvedValue('blob:test')
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const controller = new AbortController()
    try {
      const scan = extractPages(documentWithText(vi.fn()), false, controller.signal,
        () => controller.abort(), vi.fn(), new Uint8Array([1]))
      await expect(scan).rejects.toMatchObject({name: 'AbortError'})
      expect(revoke).toHaveBeenCalledWith('blob:test')
    } finally {
      worker.mockRestore()
      revoke.mockRestore()
    }
  })

  it('uses OCR only for missing or unreadable text and restores page order', async () => {
    const doc = documentWithText(async i => {
      if (!i) throw new Error('bad font')
      return i === 1 ? '原文' : '  '
    })
    const pages: Results = []
    await extractPages(doc, true, new AbortController().signal, (i, p) => { pages[i] = p }, vi.fn())
    expect(pages.map(p => p?.method)).toEqual(['ocr', 'text', 'ocr'])
    expect(plainText(pages)).toBe('scan 1\n\n原文\n\nscan 3')
    pages[1]!.text = 'revised'
    expect(plainText(pages)).toBe('scan 1\n\nrevised\n\nscan 3')
    expect(pages[1]!.original).toBe('原文')
  })

  it('ignores a hidden PDF text layer when scanning the entire document', async () => {
    const read = vi.fn(async () => 'hidden text')
    const pages: Results = []
    await extractPages(documentWithText(read), false, new AbortController().signal, (i, p) => { pages[i] = p }, vi.fn())
    expect(read).not.toHaveBeenCalled()
    expect(plainText(pages)).toBe('scan 1\n\nscan 2\n\nscan 3')
  })

  it('does not overwrite edits or emit data after a scan is cancelled', async () => {
    const controller = new AbortController()
    const report = vi.fn()
    const doc = documentWithText(async i => {
      if (i === 1) controller.abort()
      return 'Page ' + (i + 1)
    })
    await expect(extractPages(doc, true, controller.signal, report, vi.fn())).rejects.toMatchObject({name:'AbortError'})
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(0, {method:'text', text:'Page 1', original:'Page 1'})
  })
})

describe('local Japanese model', () => {
  const { readJapaneseModel } = japanese
  it('rejects empty, oversized and truncated models', async () => {
    await expect(readJapaneseModel(new Blob())).rejects.toThrow()
    await expect(readJapaneseModel(new Blob([new Uint8Array(2471261)]))).rejects.toThrow('size')
    await expect(readJapaneseModel(new Blob([new Uint8Array([0x1f, 0x8b])]))).rejects.toThrow()
  })

  it('limits the decompressed size and checks the model contents', async () => {
    const zipped = gzipSync(new Uint8Array(2471261))
    await expect(readJapaneseModel(new Blob([zipped]))).rejects.toThrow('too large')
    await expect(readJapaneseModel(new Blob([new Uint8Array(2471260)]))).rejects.toThrow('Unexpected model')
  })
})

import { beforeEach, expect, it, vi } from 'vitest'
import { createPrivacyQueue } from '@/features/privacy/queue'
import { inspectMetadata } from '@/features/privacy/metadata'
import { openSource, type Source } from '@/features/redact/source'
import { recognizePages } from '@/features/redact/ocr'

vi.mock('@/features/redact/source', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/redact/source')>(),
  openSource: vi.fn(),
}))
vi.mock('@/features/privacy/metadata', () => ({ inspectMetadata: vi.fn() }))
vi.mock('@/features/redact/ocr', () => ({ recognizePages: vi.fn() }))

const pdf = new File(['sample'], 'a.pdf')
const image = new File(['image'], 'b.png')
const phone = { text: '13800138000', x: 10, y: 10, w: 110, h: 20 }
const sample = (): Source => ({
  count: 2,
  render: vi.fn(),
  inspect: async index => ({ runs: index ? [] : [phone], needsOcr: index === 1 }),
})
const opened = vi.mocked(openSource)
const ocr = vi.mocked(recognizePages)
const metadata = vi.mocked(inspectMetadata)
const until = (predicate: () => boolean) => vi.waitFor(() => expect(predicate()).toBe(true), { interval: 5 })

beforeEach(() => {
  vi.resetAllMocks()
  opened.mockImplementation(async () => sample())
  metadata.mockResolvedValue({ flags: ['title'], incomplete: false })
  ocr.mockImplementation(async (_, pages, signal, report, progress) => {
    for (const page of pages) {
      signal.throwIfAborted()
      progress({ kind: 'ocr', page: page + 1 }, 80)
      if (!page) report(0, [{ kind:'phone', x:5, y:5, w:120, h:30 }])
    }
  })
})

it('runs a mixed batch once across a strict remount and releases each source before the next', async () => {
  const first = Promise.withResolvers<Source>()
  opened.mockReturnValueOnce(first.promise).mockImplementationOnce(async () => {
    expect(opened.mock.calls[0][1].aborted).toBe(true)
    return sample()
  })
  const queue = createPrivacyQueue([pdf, image])
  const { snapshot } = queue
  const updates: number[] = []
  queue.subscribe(vi.fn())()
  const stop = queue.subscribe(() => {
    const progress = snapshot().progress
    if (progress?.stage.kind === 'ocr') updates.push(progress.id)
  })
  await until(() => opened.mock.calls.length === 1)
  queue.append([pdf, image, pdf])
  queue.append([pdf, image, pdf])
  expect(snapshot().items.map(i => i.state)).toEqual(['scanning','queued','queued'])
  first.resolve(sample())
  await until(() => snapshot().items.every(i => i.state === 'done'))
  expect(snapshot().items.map(i => i.id)).toEqual([1,2,3])
  expect(snapshot().items[0].pages[0]).toHaveLength(1)
  expect(snapshot().items[0].pages[1]).toEqual([])
  expect(snapshot().items[0].metadata?.flags).toEqual(['title'])
  expect(updates).toEqual([1,2,3])
  expect(snapshot().progress).toBeUndefined()
  expect(opened.mock.calls.map(([file]) => file)).toEqual([pdf,image,pdf])
  expect(opened.mock.calls.every(([,signal]) => signal.aborted)).toBe(true)
  stop()
})

it('quarantines failed files and incomplete OCR, and tolerates a metadata read error', async () => {
  opened.mockRejectedValueOnce({ name:'PasswordException' }).mockRejectedValueOnce(new Error('bad image'))
  ocr.mockRejectedValueOnce(new Error('OCR failed'))
  metadata.mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error())
  const queue = createPrivacyQueue([pdf, image, image, pdf])
  const stop = queue.subscribe(vi.fn())
  await until(() => queue.snapshot().items[3].state === 'done')
  const { items } = queue.snapshot()
  expect(items.map(i => i.error)).toEqual(['protected','unreadable','incomplete',undefined])
  expect(items[2].pages).toEqual([])
  expect(items[3].metadata).toEqual({ flags: [], incomplete: true })
  expect(items[3].pages[0][0].kind).toBe('phone')
  queue.retry(3, true)
  await until(() => queue.snapshot().items[2].state === 'done')
  expect(opened).toHaveBeenCalledTimes(5)
  expect(ocr.mock.calls.at(-1)?.[1]).toEqual([0,1])
  expect(queue.snapshot().items[3]).toBe(items[3])
  expect(queue.snapshot().items[2].pages[0]).toEqual([{ kind:'phone', x:5, y:5, w:120, h:30 }])
  expect(queue.snapshot().items[2].error).toBeUndefined()
  stop()
})

it('resumes even if the cancelled PDF loader stays pending and ignores a late completion', async () => {
  const previous = Promise.withResolvers<Source>()
  const resumed = Promise.withResolvers<Source>()
  opened.mockReturnValueOnce(previous.promise).mockReturnValueOnce(resumed.promise)
  const queue = createPrivacyQueue([pdf, image])
  const unsubscribe = queue.subscribe(vi.fn())
  await until(() => opened.mock.calls.length === 1)
  queue.pause()
  queue.resume()
  await until(() => opened.mock.calls.length === 2)
  expect(opened.mock.calls[0][1].aborted).toBe(true)
  previous.resolve(sample())
  await previous.promise
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(queue.snapshot().items.map(row => row.state)).toEqual(['scanning','queued'])
  expect(opened).toHaveBeenCalledTimes(2)
  expect(metadata).not.toHaveBeenCalled()
  resumed.resolve(sample())
  await until(() => queue.snapshot().items.every(row => row.state === 'done'))
  expect(opened.mock.calls.map(([file]) => file)).toEqual([pdf, pdf, image])
  unsubscribe()
})

it('pauses during OCR and resumes without rescanning completed files or retaining stale masks', async () => {
  const hold = Promise.withResolvers<void>()
  ocr.mockResolvedValueOnce().mockImplementationOnce(async (_, __, ___, report, progress) => {
    progress({ kind: 'ocr', page: 2 }, 40)
    await hold.promise
    report(1, [{ kind:'card', x:1, y:2, w:3, h:4 }])
    progress({ kind: 'ocr', page: 2 }, 100)
  })
  const queue = createPrivacyQueue([pdf, image])
  const stop = queue.subscribe(vi.fn())
  await until(() => queue.snapshot().progress?.value === 40)
  queue.pause()
  expect(queue.snapshot().paused).toBe(true)
  expect(queue.snapshot().progress).toBeUndefined()
  expect(queue.snapshot().items.map(i => i.state)).toEqual(['done','queued'])
  expect(opened.mock.calls[1][1].aborted).toBe(true)
  queue.append([pdf, image, image])
  queue.resume()
  expect(opened).toHaveBeenCalledTimes(2)
  hold.resolve()
  await until(() => queue.snapshot().items.every(i => i.state === 'done'))
  expect(opened.mock.calls.map(([file]) => file)).toEqual([pdf, image, image, image])
  expect(queue.snapshot().items[1].pages[1]).toEqual([])
  stop()
})

it('keeps distinct IDs for duplicate entries when removing an active item or disconnecting', async () => {
  const first = Promise.withResolvers<Source>()
  const second = Promise.withResolvers<Source>()
  opened.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const queue = createPrivacyQueue([pdf, pdf, pdf])
  const listener = vi.fn()
  const stop = queue.subscribe(listener)
  await until(() => opened.mock.calls.length === 1)
  queue.remove(2)
  expect(opened.mock.calls[0][1].aborted).toBe(false)
  queue.remove(1)
  expect(opened.mock.calls[0][1].aborted).toBe(true)
  queue.append([pdf,pdf])
  expect(queue.snapshot().items.map(i => i.id)).toEqual([3,4])
  first.reject(new Error('late failure'))
  await until(() => queue.snapshot().progress?.id === 3)
  stop()
  expect(opened.mock.calls[1][1].aborted).toBe(true)
  listener.mockClear()
  second.resolve(sample())
  await second.promise
  expect(listener).not.toHaveBeenCalled()
  expect(metadata).not.toHaveBeenCalled()
  expect(opened).toHaveBeenCalledTimes(2)
})

it('stops OCR for manual review, ignores late results and retries every page on demand', async () => {
  const hold = Promise.withResolvers<void>()
  ocr.mockImplementationOnce(async (_, __, ___, report, progress) => {
    progress({ kind: 'ocr', page: 2 }, 55)
    await hold.promise
    report(1, [{ kind:'card', x:1, y:1, w:20, h:15 }])
    progress({ kind: 'ocr', page: 2 }, 100)
  })
  const queue = createPrivacyQueue([pdf])
  const unsubscribe = queue.subscribe(vi.fn())
  await until(() => queue.snapshot().progress?.value === 55)
  expect(queue.snapshot().items[0].pages).toEqual([])
  queue.stopScan(1)
  const stopped = queue.snapshot().items[0]
  expect(stopped).toMatchObject({
    state:'done', count:2, partial:true, metadata:{ flags:['title'], incomplete:false },
    pages:[[{ kind:'phone' }], []],
  })
  expect(queue.snapshot().progress).toBeUndefined()
  expect(opened.mock.calls[0][1].aborted).toBe(true)
  queue.append([pdf, image])
  expect(opened).toHaveBeenCalledTimes(1)
  hold.resolve()
  await until(() => queue.snapshot().items[1].state === 'done')
  expect(queue.snapshot().items[0]).toBe(stopped)
  expect(stopped.pages[1]).toEqual([])
  queue.remove(2)
  queue.retry(1, true)
  await until(() => queue.snapshot().items[0].state === 'done')
  expect(ocr.mock.calls.at(-1)?.[1]).toEqual([0,1])
  expect(queue.snapshot().items[0].partial).toBeUndefined()
  expect(queue.snapshot().items[0].pages[0]).toHaveLength(1)
  unsubscribe()
})

it('requires an opened source and marks metadata unfinished if the user stops during inspection', async () => {
  const open = Promise.withResolvers<Source>()
  opened.mockReturnValueOnce(open.promise)
  const inspect = Promise.withResolvers<Awaited<ReturnType<typeof inspectMetadata>>>()
  metadata.mockReturnValueOnce(inspect.promise)
  const queue = createPrivacyQueue([pdf])
  const unsubscribe = queue.subscribe(vi.fn())
  await until(() => opened.mock.calls.length === 1)
  queue.stopScan(1)
  expect(queue.snapshot().items[0].state).toBe('scanning')
  open.resolve(sample())
  await until(() => metadata.mock.calls.length === 1)
  queue.stopScan(1)
  expect(queue.snapshot().items[0]).toMatchObject({
    state:'done', partial:true, pages:[[],[]], metadata:{ flags:[], incomplete:true },
  })
  inspect.resolve({ flags:['title'], incomplete:false })
  await inspect.promise
  expect(queue.snapshot().items[0].metadata?.incomplete).toBe(true)
  expect(ocr).not.toHaveBeenCalled()
  unsubscribe()
})

it('requires an explicit recovery for incomplete scans and never accepts broken or locked files', async () => {
  opened.mockRejectedValueOnce({ name:'PasswordException' }).mockRejectedValueOnce(new Error('invalid image'))
  const hold = Promise.withResolvers<void>()
  ocr.mockRejectedValueOnce(new Error('interrupted')).mockReturnValueOnce(hold.promise)
  const queue = createPrivacyQueue([pdf, image, pdf, image])
  const unsubscribe = queue.subscribe(vi.fn())
  await until(() => ocr.mock.calls.length === 2)
  const { items, progress } = queue.snapshot()
  expect(items[2]).toMatchObject({ state:'failed', error:'incomplete', pages:[] })
  queue.stopScan(1)
  queue.stopScan(2)
  queue.stopScan(3)
  const recovered = queue.snapshot()
  expect(recovered.items.map(row => row.state)).toEqual(['failed','failed','done','scanning'])
  expect(recovered.items[2]).toMatchObject({ partial:true, pages:[[{ kind:'phone' }],[]] })
  expect(recovered.items[2].error).toBeUndefined()
  expect(recovered.progress).toBe(progress)
  expect(opened.mock.calls[3][1].aborted).toBe(false)
  queue.pause()
  queue.stopScan(4)
  expect(queue.snapshot().items[3].state).toBe('queued')
  hold.resolve()
  unsubscribe()
})

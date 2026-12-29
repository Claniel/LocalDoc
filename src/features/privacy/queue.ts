import { mergeMasks, type Mask } from '@/features/redact/detection'
import { openSource, scanSource, type ScanStage } from '@/features/redact/source'
import { inspectMetadata, type MetadataResult } from './metadata'

export type PrivacyItem = {
  id: number
  file: File
  state: 'queued' | 'scanning' | 'done' | 'failed'
  error?: 'protected' | 'unreadable' | 'incomplete'
  count: number
  pages: Mask[][]
  metadata?: MetadataResult
  forceOcr: boolean
}
type Snapshot = {
  items: PrivacyItem[]
  paused: boolean
  progress?: { id: number; stage: ScanStage; value: number }
}

function pending(id: number, file: File, forceOcr = false): PrivacyItem {
  return { id, file, forceOcr, state: 'queued', count: 0, pages: [] }
}

export function createPrivacyQueue(files: File[]) {
  let nextId = 1
  const add = (file: File) => pending(nextId++, file)
  let state: Snapshot = { items: files.map(add), paused: false }
  let active: AbortController | undefined
  const listeners = new Set<() => void>()

  function publish(next: Snapshot) {
    state = next
    listeners.forEach(listener => listener())
  }

  // The active document lives only in this function, never in React state.
  // Publish masks only after all text and OCR passes for the file succeed.
  async function run() {
    if (active || state.paused || !listeners.size) return
    const item = state.items.find(entry => entry.state === 'queued')
    if (!item) return
    const { file, id, forceOcr } = item
    const controller = new AbortController()
    const { signal } = controller
    active = controller
    const replace = (patch: Partial<PrivacyItem>, progress?: Snapshot['progress']) => {
      if (signal.aborted) return
      const items = state.items.map(entry => entry.id === id ? { ...entry, ...patch } : entry)
      publish({ ...state, items, progress })
    }
    let count = 0
    try {
      replace({ state: 'scanning' }, { id, stage: { kind: 'prepare' }, value: 0 })
      const source = await openSource(file, signal)
      signal.throwIfAborted()
      if (!source.count) throw new Error('Empty document')
      count = source.count
      replace({ count }, state.progress)
      const metadata = await inspectMetadata(file, source, signal).catch(() => ({ flags: [], incomplete: true }))
      signal.throwIfAborted()
      const pages = Array.from({ length: count }, (): Mask[] => [])
      await scanSource(source, signal, (page, masks) => {
        if (!signal.aborted) pages[page] = mergeMasks(pages[page], masks)
      }, (stage, value) => {
        if (!signal.aborted) publish({ ...state, progress: { id, stage, value } })
      }, forceOcr)
      replace({ state: 'done', pages, metadata })
    } catch (error) {
      const locked = error != null && typeof error === 'object' && 'name' in error && error.name === 'PasswordException'
      replace({ state: 'failed', error: locked ? 'protected' : count ? 'incomplete' : 'unreadable' })
    } finally {
      controller.abort()
      active = undefined
      void run()
    }
  }

  // Stop a file without publishing a partial result. Its pending operation
  // releases its source before the next file starts, even on a quick resume.
  function interrupt(id: number) {
    if (state.progress?.id !== id) return state.progress
    active?.abort()
    return undefined
  }

  function stop(paused: boolean) {
    active?.abort()
    const items = state.items.map(item => item.state === 'scanning'
      ? pending(item.id, item.file, item.forceOcr) : item)
    publish({ items, paused })
  }

  const pause = () => stop(true)

  function resume() {
    publish({ ...state, paused: false })
    void run()
  }

  function remove(id: number) {
    publish({ ...state, items: state.items.filter(item => item.id !== id), progress: interrupt(id) })
  }

  function retry(id: number, forceOcr: boolean) {
    const items = state.items.map(item => item.id === id ? pending(id, item.file, forceOcr) : item)
    publish({ ...state, items, progress: interrupt(id) })
    void run()
  }

  function append(files: File[]) {
    // Removal is by ID in both the workspace and this queue. Only the suffix
    // is new, even if the exact same File object was selected more than once.
    const extra = files.slice(state.items.length)
    if (!extra.length) return
    publish({ ...state, items: [...state.items, ...extra.map(add)] })
    void run()
  }

  function subscribe(listener: () => void) {
    listeners.add(listener)
    // React StrictMode may immediately disconnect and reconnect on mount.
    queueMicrotask(run)
    return () => {
      listeners.delete(listener)
      if (!listeners.size && active) stop(state.paused)
    }
  }

  return { subscribe, snapshot: () => state, append, pause, resume, remove, retry }
}

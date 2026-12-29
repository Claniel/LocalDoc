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
  partial?: boolean
  forceOcr: boolean
}
type Snapshot = {
  items: PrivacyItem[]
  paused: boolean
  progress?: { id: number; stage: ScanStage; value: number }
}
type ScanDraft = { pages: Mask[][]; metadata: MetadataResult }

function pending(id: number, file: File, forceOcr = false): PrivacyItem {
  return { id, file, forceOcr, state: 'queued', count: 0, pages: [] }
}

export function createPrivacyQueue(files: File[]) {
  let nextId = 1
  const add = (file: File) => pending(nextId++, file)
  let state: Snapshot = { items: files.map(add), paused: false }
  let active: AbortController | undefined
  const listeners = new Set<() => void>()
  // Staged masks are private to the queue until all passes finish or the user
  // explicitly opts into manual review. Never retain an open source or OCR text.
  const drafts = new Map<number, ScanDraft>()

  function publish(next: Snapshot) {
    state = next
    listeners.forEach(listener => listener())
  }

  async function run() {
    if (active || state.paused || !listeners.size) return
    const item = state.items.find(entry => entry.state === 'queued')
    if (!item) return
    const { file, id, forceOcr } = item
    const controller = new AbortController()
    const { signal } = controller
    active = controller
    // Destroying a PDF worker mid-load can leave its promise pending. Release
    // the slot on abort, after cleanup handlers and pause/remove have run.
    // A late completion of this job cannot release a subsequent job's slot.
    signal.addEventListener('abort', () => queueMicrotask(() => {
      if (active !== controller) return
      active = undefined
      void run()
    }), { once: true })
    const replace = (patch: Partial<PrivacyItem>, progress?: Snapshot['progress']) => {
      if (signal.aborted) return
      const items = state.items.map(entry => entry.id === id ? { ...entry, ...patch } : entry)
      publish({ ...state, items, progress })
    }
    try {
      replace({ state: 'scanning' }, { id, stage: { kind: 'prepare' }, value: 0 })
      const source = await openSource(file, signal)
      signal.throwIfAborted()
      const { count } = source
      if (!Number.isSafeInteger(count) || count < 1) throw new Error('Empty document')
      const pages = Array.from({ length: count }, (): Mask[] => [])
      const draft: ScanDraft = { pages, metadata: { flags: [], incomplete: true } }
      drafts.set(id, draft)
      replace({ count }, state.progress)
      signal.throwIfAborted()
      const metadata = await inspectMetadata(file, source, signal).catch(() => ({ flags: [], incomplete: true }))
      signal.throwIfAborted()
      draft.metadata = metadata
      await scanSource(source, signal, (page, masks) => {
        if (!signal.aborted) pages[page] = mergeMasks(pages[page], masks)
      }, (stage, value) => {
        if (!signal.aborted) publish({ ...state, progress: { id, stage, value } })
      }, forceOcr)
      signal.throwIfAborted()
      drafts.delete(id)
      replace({ state: 'done', pages, metadata })
    } catch (error) {
      if (signal.aborted) return
      const locked = error != null && typeof error === 'object' && 'name' in error && error.name === 'PasswordException'
      if (locked) drafts.delete(id)
      replace({ state: 'failed', error: locked ? 'protected' : drafts.has(id) ? 'incomplete' : 'unreadable' })
    } finally {
      controller.abort()
    }
  }

  // Interrupting a queued or failed file must not cancel a different scan.
  function interrupt(id: number) {
    drafts.delete(id)
    if (state.progress?.id !== id) return state.progress
    active?.abort()
    return undefined
  }

  function stopScan(id: number) {
    const draft = drafts.get(id)
    const item = state.items.find(entry => entry.id === id)
    if (!draft || !item || item.count !== draft.pages.length) return
    if (item.state !== 'scanning' && !(item.state === 'failed' && item.error === 'incomplete')) return
    const progress = interrupt(id)
    const result: PrivacyItem = { ...item, ...draft, state: 'done', partial: true, error: undefined }
    publish({ ...state, items: state.items.map(entry => entry.id === id ? result : entry), progress })
  }

  function stop(paused: boolean) {
    if (state.progress) drafts.delete(state.progress.id)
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

  return { subscribe, snapshot: () => state, append, pause, resume, stopScan, remove, retry }
}

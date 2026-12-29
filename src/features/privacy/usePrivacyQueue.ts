import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPrivacyQueue } from './queue'

export type { PrivacyItem } from './queue'

export function usePrivacyQueue(files: File[]) {
  const [queue] = useState(() => createPrivacyQueue(files))
  const snapshot = useSyncExternalStore(queue.subscribe, queue.snapshot)
  useEffect(() => queue.append(files), [queue, files])
  const { pause, resume, stopScan, remove, retry } = queue
  return { ...snapshot, pause, resume, stopScan, remove, retry }
}

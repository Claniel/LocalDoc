import { useMemo, useState } from 'react'
import type { Focus } from './classify'
import type { Change } from './diff'
import type { DocumentText } from './extract'
import { kind, pageAt, type Pair } from './report'

export const categories = ['all', 'amount', 'date', 'percent', 'negation', 'other'] as const
export type Category = typeof categories[number]
type Filters = {
  category: Category
  type: 'all' | ReturnType<typeof kind>
  status: 'all' | 'pending' | 'reviewed'
}
const defaults: Filters = { category: 'all', type: 'all', status: 'all' }

export function countCategories(focus: Focus[][]) {
  const counts = { all: focus.length, amount: 0, date: 0, percent: 0, negation: 0, other: 0 }
  for (const tags of focus) {
    if (!tags.length) counts.other++
    for (const tag of tags) counts[tag]++
  }
  return counts
}

// Keep the original change ID for the whole review, even as items leave a filter.
export function matchingIds(changes: Change[], focus: Focus[][], filters: Filters, reviewed: ReadonlySet<number>) {
  const { category, type, status } = filters
  const ids: number[] = []
  changes.forEach((change, id) => {
    if (type !== 'all' && kind(change) !== type) return
    if (status !== 'all' && reviewed.has(id) !== (status === 'reviewed')) return
    if (category === 'other' ? focus[id].length : category !== 'all' && !focus[id].includes(category)) return
    ids.push(id)
  })
  return ids
}

function initial(changes: Change[]) {
  return { changes, filters: defaults, reviewed: new Set<number>(), anchor: 0, jump: 0, manual: undefined as Pair<number> | undefined }
}

export function useReviewState(changes: Change[], focus: Focus[][], docs?: Pair<DocumentText>) {
  const [state, setState] = useState(() => initial(changes))
  // OCR or whitespace settings can completely change the offsets and IDs.
  if (state.changes !== changes) setState(initial(changes))
  const { filters, reviewed, manual, anchor, jump } = state
  const counts = useMemo(() => countCategories(focus), [focus])
  const ids = useMemo(() => matchingIds(changes, focus, filters, reviewed), [changes, focus, filters, reviewed])
  const visible = useMemo(() => ids.length === changes.length ? changes : ids.map(id => changes[id]), [changes, ids])
  const position = ids.findIndex(id => id >= anchor)
  const cursor = position === -1 ? ids.length - 1 : position
  const selected = manual ? undefined : changes[ids[cursor]]
  const pages: Pair<number> = manual ?? (docs && selected
    ? [pageAt(docs[0], selected.a), pageAt(docs[1], selected.b)] : [0, 0])

  function filter(next: Partial<Filters>) {
    setState({ ...state, filters: { ...filters, ...next }, manual: undefined, anchor: 0 })
  }
  function select(id: number) {
    setState({ ...state, manual: undefined, anchor: id, jump: jump + 1 })
  }
  function toggle(id: number) {
    const next = new Set(reviewed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setState({ ...state, reviewed: next, anchor: id, manual: undefined })
  }
  return {
    filters, reviewed, ids, visible, counts, cursor, selected, pages, jump, filter, select, toggle,
    clear: () => filter(defaults),
    browse: (manual: Pair<number>) => setState({ ...state, manual }),
  }
}
export type ReviewList = ReturnType<typeof useReviewState>

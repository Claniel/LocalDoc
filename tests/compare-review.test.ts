import { expect, it } from 'vitest'
import { countCategories, matchingIds } from '@/features/compare/reviewState'
import type { Focus } from '@/features/compare/classify'

const changes = [
  { a:0, endA:0, b:0, endB:5 },
  { a:3, endA:6, b:8, endB:9 },
  { a:7, endA:8, b:10, endB:10 },
  { a:9, endA:10, b:11, endB:12 },
]
const focus: Focus[][] = [[], ['amount', 'negation'], ['negation'], ['amount']]
const reviewed = new Set([0,1])

it('counts a multi-label change only once in the total', () => {
  expect(countCategories(focus)).toEqual({all:4, amount:2, date:0, percent:0, negation:2, other:1})
})

it('intersects filters using stable IDs from the original document', () => {
  const match = (filters: Parameters<typeof matchingIds>[2]) => matchingIds(changes,focus,filters,reviewed)
  expect(match({category:'all', type:'all', status:'all'})).toEqual([0,1,2,3])
  expect(match({category:'other', type:'add', status:'reviewed'})).toEqual([0])
  expect(match({category:'amount', type:'edit', status:'pending'})).toEqual([3])
  expect(match({category:'negation', type:'remove', status:'reviewed'})).toEqual([])
  expect(match({category:'negation', type:'all', status:'all'})).toEqual([1,2])
})

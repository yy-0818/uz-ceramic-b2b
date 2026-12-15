import { expect, it } from 'vitest'
import { mergeWindow } from '@/composables/chat/messageWindow'
const a = { id: 'a', created_at: '1', body: 'first' }
const b = { ...a, id: 'b' }
it('handles first arrival, edits, withdrawals and older pages', () => {
  expect(mergeWindow([], [a], 2)).toEqual([a])
  const edited = { ...b, body: 'updated' }
  expect(mergeWindow([a, b], [a, edited], 2)).toEqual([a, edited])
  expect(mergeWindow([a, b], [a], 2)).toEqual([a])
  expect(mergeWindow([a], [], 2)).toEqual([])
  expect(mergeWindow([a, b], [b, { ...a, id: 'c' }], 2).map((m) => m.id)).toEqual(['a', 'b', 'c'])
})

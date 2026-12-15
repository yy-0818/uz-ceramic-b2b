import { it, expect, vi } from 'vitest'
import { useOrderAttachments } from '@/composables/useOrderAttachments'
const api = vi.hoisted(() => ({ upload: vi.fn(), upsert: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => api, storage: { from: () => api } } }))
it('retries only metadata after a lost response without deleting linked objects', async () => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  api.upload.mockResolvedValue({ error: null })
  api.upsert.mockResolvedValueOnce({}).mockRejectedValueOnce(Error('timeout')).mockResolvedValue({})
  const files = useOrderAttachments()
  for (const name of ['a', 'b']) files.add(new File(['a'], name + '.png', { type: 'image/png' }), 'account')
  await expect(files.uploadAll('order', 'account')).rejects.toThrow('INCOMPLETE')
  expect(files.successful.value).toHaveLength(1)
  await files.uploadAll('order', 'account', null, files.items.value[1].id)
  expect(api.upload).toHaveBeenCalledTimes(2)
  expect(api.upsert.mock.calls[2]).toEqual(api.upsert.mock.calls[1])
  expect(files.successful.value).toHaveLength(2)
})

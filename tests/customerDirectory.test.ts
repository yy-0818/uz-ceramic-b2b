import { beforeEach, describe, expect, it, vi } from 'vitest'
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke } } }))
import {
  customerDirectory,
  invokeCustomerService,
  readCustomerDirectory,
  resetCustomerDirectory,
} from '@/lib/customerDirectory'

import { loadLocale, setLocale } from '@/lib/i18n'
beforeEach(async () => {
  await loadLocale('zh')
  setLocale('zh')
  resetCustomerDirectory()
  invoke.mockReset()
})
const result = (name: string) => ({
  data: { accounts: [{ id: name, account_name: name }], retrieved_at: '2026-12-05T00:00:00Z' },
  error: null,
})
describe('external directory request lifecycle', () => {
  it.each(['quote', 'price-config', 'save-price-links'])(
    'explains old backend rejection for %s without blaming external customer data',
    async (action) => {
      invoke.mockResolvedValueOnce({
        data: null,
        error: {
          message: 'Edge Function returned a non-2xx status code',
          context: new Response(JSON.stringify({ error: '客户资料已改为外部读取，请刷新页面使用最新版本' }), {
            status: 400,
          }),
        },
      })
      await expect(invokeCustomerService({ action })).rejects.toThrow('价格后台尚未更新')
    },
  )
  it('coalesces simultaneous reads and fetches fresh data on the next read', async () => {
    let resolve!: (value: unknown) => void
    invoke.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done
        }),
    )
    const a = readCustomerDirectory()
    const b = readCustomerDirectory()
    expect(a).toBe(b)
    resolve(result('first'))
    await a
    invoke.mockResolvedValueOnce(result('renamed'))
    expect((await readCustomerDirectory())[0]?.account_name).toBe('renamed')
    expect(invoke).toHaveBeenCalledTimes(2)
  })
  it('does not restore another session’s directory when an old request completes', async () => {
    let resolve!: (value: unknown) => void
    invoke.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done
        }),
    )
    const old = readCustomerDirectory()
    resetCustomerDirectory()
    invoke.mockResolvedValueOnce(result('new-session'))
    await readCustomerDirectory()
    resolve(result('old-session'))
    expect(await old).toEqual([])
    expect(customerDirectory.value[0]?.id).toBe('new-session')
  })
  it('surfaces source failures, retains the last displayed data and retries', async () => {
    invoke.mockResolvedValueOnce(result('last'))
    await readCustomerDirectory()
    invoke.mockResolvedValueOnce({ error: { message: 'source unavailable' }, data: null })
    await expect(readCustomerDirectory()).rejects.toThrow('source unavailable')
    expect(customerDirectory.value[0]?.id).toBe('last')
    invoke.mockResolvedValueOnce(result('recovered'))
    expect((await readCustomerDirectory())[0]?.id).toBe('recovered')
  })
  it('keeps ordinary reads separate from explicit sync and ignores a late older response', async () => {
    let finishRead!: (value: unknown) => void
    invoke.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = resolve
        }),
    )
    const older = readCustomerDirectory()
    invoke.mockResolvedValueOnce(result('synced'))
    await readCustomerDirectory(false, true)
    expect(invoke).toHaveBeenLastCalledWith('uzi-erp-customers', { body: { action: 'sync', includeArchived: false } })
    finishRead(result('older'))
    await older
    expect(customerDirectory.value[0]?.id).toBe('synced')
  })
})

it('reuses the authenticated directory for navigation but refreshes after explicit sync', async () => {
  invoke.mockResolvedValueOnce(result('initial')).mockResolvedValueOnce(result('sync'))
  await readCustomerDirectory()
  expect((await readCustomerDirectory(false, false, true))[0]?.id).toBe('initial')
  await readCustomerDirectory(false, true)
  expect((await readCustomerDirectory(false, false, true))[0]?.id).toBe('sync')
  expect(invoke).toHaveBeenCalledTimes(2)
})

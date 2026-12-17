import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { localeOptions, setLocale, loadLocale } from '@/lib/i18n'
import InviteDialog from '@/views/admin/accounts-admin/InviteDialog.vue'

it('copies the displayed invitation in each language separately from the link', async () => {
  await setLocale('zh')
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  const url = 'https://example.org/customer-invite?token=test'
  const wrapper = mount(InviteDialog, {
    props: {
      open: true,
      loading: false,
      target: { account_name: 'Test' } as any,
      invMgr: {} as any,
      inviteResult: { url, token: 'test', expiresAt: '2026-12-24' },
    },
    global: { stubs: { Dialog: { template: '<div><slot /></div>' } } },
  })
  try {
    const button = (label: string) => wrapper.findAll('button').find((b) => b.text() === label)!
    const copies = new Set<string>()
    for (const { code, native } of localeOptions) {
      await loadLocale(code)
      await button(native).trigger('click')
      await wrapper.vm.$nextTick()
      const preview = wrapper.get('.whitespace-pre-wrap').text()
      expect(preview).toContain(url)
      await button('复制全文').trigger('click')
      expect(write).toHaveBeenLastCalledWith(preview)
      copies.add(preview)
    }
    expect(copies.size).toBe(localeOptions.length)
    await wrapper.get('[aria-label="复制链接"]').trigger('click')
    expect(write).toHaveBeenLastCalledWith(url)
  } finally {
    wrapper.unmount()
    write.mockRestore()
  }
})

it('shows only an active invite for the selected account and removes it on revocation', async () => {
  await setLocale('zh')
  const valid = { account_id: 'a', status: 'pending', expires_at: '2099-02-03T10:15:00Z', token: 'active' }
  const rows = [
    { ...valid, token: 'other', account_id: 'b' },
    { ...valid, token: 'used', status: 'used' },
    { ...valid, token: 'expired', expires_at: '2020-01-01' },
    valid,
  ]
  const wrapper = mount(InviteDialog, {
    props: {
      open: true,
      loading: false,
      target: { id: 'a', account_name: 'Test' } as any,
      invMgr: { invites: { value: rows }, loading: { value: false } } as any,
      inviteResult: null,
    },
    global: { stubs: { Dialog: { template: '<div><slot /></div>' } } },
  })
  expect(wrapper.text()).toContain('token=active')
  expect(wrapper.text()).toContain('2099')
  expect(wrapper.emitted('generate')).toBeUndefined()
  await wrapper.setProps({
    invMgr: {
      invites: { value: rows.map((row) => (row === valid ? { ...row, status: 'revoked' } : row)) },
      loading: { value: false },
    } as any,
  })
  expect(wrapper.text()).toContain('生成邀请链接')
  wrapper.unmount()
})

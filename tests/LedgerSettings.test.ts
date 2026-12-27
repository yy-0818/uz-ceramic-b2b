import { mount, flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import Select from '@/components/ui/Select.vue'
import Button from '@/components/ui/Button.vue'
import LedgerSettings from '@/views/admin/accounts-admin/LedgerSettings.vue'
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/accountRpc', () => ({ accountRpc: rpc }))
vi.mock('@/composables/useAuth', () => ({ getAuthState: () => ({ appUser: { value: { is_super_admin: true } } }) }))
it('shows association alerts and saves exclusions with the original settings revision', async () => {
  rpc.mockResolvedValue({ selected: ['a'], excluded: [], mode: 'selected', revision: 2, issues: { x: '分类冲突' } })
  const wrapper = mount(LedgerSettings, {
    props: { parents: [{ id: 'a', account_name: '客户甲' }] },
    global: { stubs: { Dialog: { props: ['open'], template: '<div v-if="open"><slot/></div>' } } },
  })
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('分类冲突')
  await wrapper.findAll('input[type=checkbox]')[1]!.setValue(true)
  await wrapper.getComponent(Select).setValue('all')
  await wrapper.get('fieldset').getComponent(Button).trigger('click')
  await flushPromises()
  expect(rpc).toHaveBeenLastCalledWith('ledger_settings', {
    p_mode: 'all',
    p_selected: [],
    p_excluded: ['a'],
    p_revision: 2,
  })
  wrapper.unmount()
})

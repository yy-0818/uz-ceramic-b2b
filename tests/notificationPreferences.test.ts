import { flushPromises, mount } from '@vue/test-utils'
import { it, expect, vi } from 'vitest'
import NotificationPreferences from '@/components/chat/NotificationPreferences.vue'
const account = vi.hoisted(() => ({ role: 'customer' }))
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))
vi.mock('@/lib/i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))
vi.mock('@/composables/useAuth', () => ({ useAuth: () => ({ appUser: { value: { id: 'one', role: account.role } } }) }))
it('keeps the last saved value on failure and retries the same category', async () => {
  rpc
    .mockResolvedValueOnce({ data: [] })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ data: ['stock_receipt'] })
  const panel = mount(NotificationPreferences)
  await flushPromises()
  const buttons = panel.findAll('[role=switch]')
  expect(buttons).toHaveLength(4)
  const stock = buttons[1]!
  await stock.trigger('click')
  await flushPromises()
  expect(stock.attributes('aria-checked')).toBe('true')
  await panel.get('[role=alert] button').trigger('click')
  await flushPromises()
  expect(rpc).toHaveBeenLastCalledWith('notification_preferences', { category_: 'stock_receipt', enabled_: false })
  expect(stock.attributes('aria-checked')).toBe('false')
  expect(panel.find('[role=alert]').exists()).toBe(false)
  panel.unmount()
  const reopened = mount(NotificationPreferences)
  await flushPromises()
  expect(reopened.findAll('[role=switch]')[1]?.attributes('aria-checked')).toBe('false')
  reopened.unmount()
})

it('shows only active notification categories for staff', async () => {
  account.role = 'admin'
  rpc.mockResolvedValueOnce({ data: [] })
  const panel = mount(NotificationPreferences)
  await flushPromises()
  expect(panel.findAll('[role=switch]').map((b) => b.text())).toEqual([
    'notif.messagesCategory',
    'notif.kind.stock_receipt',
    'notif.ordersCategory',
    'notif.kind.system',
  ])
  panel.unmount()
})

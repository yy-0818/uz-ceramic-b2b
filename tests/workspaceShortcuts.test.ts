import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { ChevronRight } from 'lucide-vue-next'
import ShortcutPicker from '@/views/workspace/ShortcutPicker.vue'

const available = ['/catalog', '/orders', '/chat', '/inventory', '/prices', '/showroom'].map((to) => ({
  to,
  name: to,
  icon: ChevronRight,
}))
const slot = (i: number) => '[data-slot="' + i + '"]'
const choice = (to: string) => '[data-choice="' + to + '"]'

it('replaces a full nav in either direction and swaps existing entries without duplicates', async () => {
  const selected = available.slice(0, 4)
  const picker = mount(ShortcutPicker, { props: { navigation: true, available, selected } })
  expect(picker.findAll('[data-slot]')).toHaveLength(4)
  await picker.get(slot(1)).trigger('click')
  await picker.get(choice('/prices')).trigger('click')
  await picker.get(choice('/showroom')).trigger('click')
  await picker.get(slot(3)).trigger('click')
  await picker.get(slot(0)).trigger('click')
  await picker.get(choice('/orders')).trigger('click')
  expect(picker.emitted('setNavigation')).toEqual([
    [['/catalog', '/prices', '/chat', '/inventory']],
    [['/catalog', '/orders', '/chat', '/showroom']],
    [['/orders', '/catalog', '/chat', '/inventory']],
  ])
  expect(picker.emitted('toggle')).toBeUndefined()
  expect(selected.map((i) => i.to)).toEqual(['/catalog', '/orders', '/chat', '/inventory'])
  picker.unmount()
})

it('retains a displaced first-row shortcut when promoting or adding another one', async () => {
  const order = available.slice(0, 5).map((item) => item.to)
  const picker = mount(ShortcutPicker, {
    props: {
      navigation: false,
      available,
      selected: available.slice(0, 5),
      onToggle: (path: string) => order.push(path),
      onMove: (from: number, to: number) => order.splice(to, 0, ...order.splice(from, 1)),
    },
  })
  await picker.get('[data-promote="/prices"]').trigger('click')
  await picker.get(slot(1)).trigger('click')
  expect(order).toEqual(['/catalog', '/prices', '/chat', '/inventory', '/orders'])
  await picker.setProps({ selected: order.map((path) => available.find((i) => i.to === path)!) })
  await picker.get(slot(0)).trigger('click')
  await picker.get(choice('/showroom')).trigger('click')
  expect(order).toEqual(['/showroom', '/prices', '/chat', '/inventory', '/orders', '/catalog'])
  picker.unmount()
})

it('keeps native preview dragging active through pointer cancellation', async () => {
  const picker = mount(ShortcutPicker, { props: { navigation: true, available, selected: available.slice(0, 3) } })
  await picker.get(slot(0)).trigger('dragstart')
  await picker.get(slot(0)).trigger('pointercancel', { pointerType: 'mouse', pointerId: 1 })
  await picker.get(slot(2)).trigger('drop')
  expect(picker.emitted('setNavigation')).toEqual([[['/orders', '/chat', '/catalog']]])
  picker.unmount()
})

it('waits for a long press and cancels a drag if the gesture is interrupted', async () => {
  vi.useFakeTimers()
  const picker = mount(ShortcutPicker, { props: { navigation: true, available, selected: available.slice(0, 3) } })
  const source = picker.get(slot(0))
  const event = { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 10, clientY: 10 }
  try {
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(picker.get(slot(2)).element)
    Object.defineProperty(source.element, 'setPointerCapture', { value: vi.fn() })
    await source.trigger('pointerdown', event)
    await source.trigger('pointerup', event)
    await source.trigger('pointerdown', event)
    vi.advanceTimersByTime(350)
    await source.trigger('pointercancel', event)
    await source.trigger('pointerup', event)
    expect(picker.emitted('setNavigation')).toBeUndefined()
    await source.trigger('pointerdown', event)
    vi.advanceTimersByTime(350)
    await source.trigger('pointermove', { ...event, clientX: 200 })
    await source.trigger('pointerup', { ...event, clientX: 200 })
    expect(picker.emitted('setNavigation')).toEqual([[['/orders', '/chat', '/catalog']]])
  } finally {
    picker.unmount()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})

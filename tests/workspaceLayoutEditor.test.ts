import { beforeAll, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { setLocale } from '@/lib/i18n'
import { layoutFor, type Block, type Module } from '@/views/workspace/preferences'
import {
  blockMime,
  editorColumns,
  effectiveSplit,
  moveBlock,
  priorities,
  prioritize,
} from '@/views/workspace/layoutEditor'
import LayoutEditor from '@/views/workspace/LayoutEditor.vue'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
beforeAll(() => setLocale('zh'))

const ids = (blocks: Block[]) => blocks.map((b) => b.id)
const customer: Module[] = ['tasks', 'recent', 'favorites', 'messages', 'progress', 'pins', 'analysis', 'tools']

it('uses visible columns at workspace width thresholds without changing the chosen split', () => {
  const layout = layoutFor(['tasks', 'pins'], false)
  const both = layout.blocks
  expect([719, 720, 959, 960].map((width) => effectiveSplit(2, width, both))).toEqual([1, 3, 3, 2])
  expect(effectiveSplit(3, 1280, both)).toBe(3)
  expect(effectiveSplit(1, 1280, both)).toBe(1)
  expect(effectiveSplit(2, 1280, both.slice(1))).toBe(1)
  expect(effectiveSplit(2, 1280, [])).toBe(1)
  expect(editorColumns(layout, true).map((c) => c.column)).toEqual(['single'])
  expect(editorColumns({ ...layout, split: 1 }, false).map((c) => c.column)).toEqual(['single'])
})

it('reorders visible slots in one column, skipping hidden modules and the opposite column', () => {
  const layout = layoutFor(['tasks', 'pins', 'analysis', 'recent', 'tools'], false)
  layout.blocks[2]!.hidden = true
  const next = moveBlock(layout.blocks, 'recent', 'main', 'tasks')
  expect(ids(next)).toEqual(['recent', 'pins', 'analysis', 'tasks', 'tools'])
  expect(next[2]).toBe(layout.blocks[2])
  expect(next[1]).toBe(layout.blocks[1])
  expect(moveBlock(next, 'tasks', 'main', 'analysis')).toBe(next)
  expect(moveBlock(next, 'analysis', 'side')).toBe(next)
  expect(moveBlock(next, 'balance', 'side')).toBe(next)
  const single = moveBlock(next, 'tasks', 'single', 'pins')
  expect(ids(single)).toEqual(['recent', 'tasks', 'analysis', 'pins', 'tools'])
  expect(single[3]!.right).toBe(true)
  expect(single[1]!.right).toBe(false)
})

it('moves before a target in another column, including transfers into an empty column', () => {
  const layout = layoutFor(['tasks', 'recent', 'analysis'], false)
  const one = moveBlock(layout.blocks, 'analysis', 'side')
  expect(one.at(-1)).toMatchObject({ id: 'analysis', right: true, fold: true })
  expect(layout.blocks[2]!.right).toBe(false)
  const two = moveBlock(one, 'recent', 'side', 'analysis')
  const groups = editorColumns({ ...layout, blocks: two }, false)
  expect(groups.map((c) => ids(c.visible))).toEqual([['tasks'], ['recent', 'analysis']])
  const three = moveBlock(two, 'tasks', 'side')
  expect(editorColumns({ ...layout, blocks: three }, false).map((c) => ids(c.visible))).toEqual([
    [],
    ['recent', 'analysis', 'tasks'],
  ])
  expect(effectiveSplit(layout.split, 1100, three)).toBe(1)
})

it('builds shortcuts only from permitted modules, keeps non-priority preferences and opens key purchases', () => {
  const layout = layoutFor(customer, true)
  layout.blocks.forEach((b) => {
    b.hidden = true
    b.fold = true
  })
  const options = priorities(layout.blocks, true)
  expect(options.find((p) => p.id === 'orders')?.modules).toEqual(['tasks', 'progress', 'recent'])
  const purchase = prioritize(layout, options.find((p) => p.id === 'buy')!.modules, true)
  expect(ids(purchase.blocks).slice(0, 5)).toEqual(['pins', 'tools', 'progress', 'favorites', 'analysis'])
  expect(purchase.blocks.slice(0, 4).every((b) => !b.hidden && !b.fold)).toBe(true)
  expect(purchase.blocks[4]).toMatchObject({ hidden: false, fold: true })
  expect(purchase.blocks.slice(5).every((b) => b.hidden && b.fold)).toBe(true)
  expect(layout.blocks.every((b) => b.hidden)).toBe(true)
  expect(priorities(layout.blocks, false).some((p) => p.id === 'buy')).toBe(false)
  const catalog = layoutFor(['pins', 'favorites'], true)
  expect(priorities(catalog.blocks, true).map((p) => p.id)).toEqual(['buy', 'pins'])
  expect(ids(prioritize(catalog, ['tasks', 'favorites'], true).blocks)).toEqual(['favorites', 'pins'])
  const child = layoutFor(['progress', 'recent', 'messages'], true)
  expect(priorities(child.blocks, true).find((p) => p.id === 'orders')?.modules).toEqual(['progress', 'recent'])
})

function editor(mobile: boolean) {
  const layout = ref(layoutFor(customer, mobile))
  const view = mount(
    defineComponent({
      components: { LayoutEditor },
      setup: () => ({ layout, mobile }),
      template:
        '<LayoutEditor v-model:layout="layout" :mobile="mobile" :customer="true" :parent="true" :width="1200" />',
    }),
    { global: { stubs: { Select: true } } },
  )
  return { layout, view }
}

it('previews the draft, undoes switches and restores previous choices before custom editing', async () => {
  const { layout, view } = editor(true)
  await view.get('[aria-label="隐藏最近订单"]').trigger('click')
  expect(view.find('select-stub').exists()).toBe(false)
  expect(view.find('[aria-label="上移待我审批"]').exists()).toBe(false)
  const original = JSON.stringify(layout.value)
  await view.get('[data-preset=buy]').trigger('click')
  expect(view.findAll('[data-layout-preview] span').map((s) => s.text())).toEqual([
    '常用入口',
    '库存与价格',
    '采购进度',
  ])
  const purchase = JSON.stringify(layout.value)
  await view.get('[data-preset=orders]').trigger('click')
  expect(view.findAll('[data-layout-preview] span').map((s) => s.text())).toEqual(['待我审批', '采购进度', '最近订单'])
  expect(view.find('select-stub').exists()).toBe(true)
  await view.get('[data-layout-undo]').trigger('click')
  expect(JSON.stringify(layout.value)).toEqual(purchase)
  await view.get('[data-preset=custom]').trigger('click')
  expect(JSON.stringify(layout.value)).toEqual(original)
  expect(view.find('[aria-label="上移待我审批"]').exists()).toBe(true)
  await view.get('[aria-label="下移待我审批"]').trigger('click')
  expect(ids(layout.value.blocks).slice(0, 3)).toEqual(['favorites', 'recent', 'tasks'])
  view.unmount()
})

it('edits the selected column, toggles single-column controls, and supports native drag and drop', async () => {
  const { layout, view } = editor(false)
  await view.get('[data-split="1"]').trigger('click')
  expect(view.find('[data-move-to]').exists()).toBe(false)
  await view.get('[data-split="3"]').trigger('click')
  expect(layout.value.split).toBe(3)
  const row = '[data-block-id=recent]'
  await view.get(row + ' [data-move-to=side]').trigger('click')
  expect(view.find('[data-column=side] ' + row).exists()).toBe(true)
  const dataTransfer = new DataTransfer()
  await view.get(row).trigger('dragstart', { dataTransfer })
  expect(dataTransfer.getData(blockMime)).toBe('recent')
  await view.get('[data-block-id=tasks]').trigger('drop', { dataTransfer })
  expect(view.get('[data-column=main] [data-block-id]').attributes('data-block-id')).toBe('recent')
  // Drags that originated in the preview do not set the editor's local drag state.
  const preview = new DataTransfer()
  preview.setData(blockMime, 'tasks')
  await view.get('[data-column=side]').trigger('drop', { dataTransfer: preview })
  expect(view.find('[data-column=side] [data-block-id=tasks]').exists()).toBe(true)
  view.unmount()
})

it('skips empty shortcuts when moving visible rows and retains their editor switch', async () => {
  const layout = layoutFor(['tasks', 'pins', 'recent'], true)
  const displayed = layout.blocks.filter((b) => b.id !== 'pins')
  const view = mount(LayoutEditor, {
    props: { layout, visible: displayed, mobile: true, width: 360, customer: true, parent: true },
    global: { stubs: { Select: true } },
  })
  await view.get('[data-preset=custom]').trigger('click')
  expect(view.find('[aria-label="下移常用入口"]').exists()).toBe(false)
  await view.get('[aria-label="下移待我审批"]').trigger('click')
  expect(ids(layout.blocks)).toEqual(['recent', 'pins', 'tasks'])
  await view.get('[aria-label="隐藏常用入口"]').trigger('click')
  expect(layout.blocks[1]!.hidden).toBe(true)
  view.unmount()
})

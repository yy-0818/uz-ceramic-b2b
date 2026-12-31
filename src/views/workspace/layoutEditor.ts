import type { Block, Layout, Module } from './preferences'

export function effectiveSplit(split: number, width: number, blocks: Block[]): number {
  if (split === 1 || width < 720 || !blocks.some((b) => b.right) || !blocks.some((b) => !b.right)) return 1
  return split === 2 && width >= 960 ? 2 : 3
}

export type Column = 'main' | 'side' | 'single'
export const blockMime = 'application/x-tileport-block'

function inColumn(block: Block, column: Column) {
  return column === 'single' || block.right === (column === 'side')
}

function shown(block: Block, displayed?: Block[]) {
  return !block.hidden && (!displayed || displayed.some((b) => b.id === block.id))
}

export function editorColumns(layout: Layout, mobile: boolean, displayed?: Block[]) {
  const columns: Column[] = mobile || layout.split === 1 ? ['single'] : ['main', 'side']
  return columns.map((column) => {
    const blocks = layout.blocks.filter((b) => inColumn(b, column))
    const visible = blocks.filter((b) => shown(b, displayed))
    return { column, blocks, visible }
  })
}

// Within a column, only swap visible slots. Hidden modules and the other column keep their places.
export function moveBlock(blocks: Block[], id: Module, column: Column, target?: Module, displayed?: Block[]): Block[] {
  const source = blocks.find((b) => b.id === id)
  if (!source || !shown(source, displayed) || id === target) return blocks
  const visible = (b: Block) => inColumn(b, column) && shown(b, displayed)
  const order = blocks.filter(visible)
  const to = target ? order.findIndex((b) => b.id === target) : order.length
  if (to < 0) return blocks
  if (!inColumn(source, column)) {
    const rest = blocks.filter((b) => b !== source)
    const index = target ? rest.findIndex((b) => b.id === target) : rest.length
    rest.splice(index, 0, { ...source, right: column === 'side' })
    return rest
  }
  order.splice(order.indexOf(source), 1)
  order.splice(to, 0, source)
  let i = 0
  return blocks.map((b) => (visible(b) ? order[i++]! : b))
}

export type Priority = 'buy' | 'orders' | 'pins'

export function priorities(blocks: Block[], customer: boolean) {
  const available = new Set(blocks.map((b) => b.id))
  const options: { id: Priority; modules: Module[] }[] = []
  function add(id: Priority, ids: Module[]) {
    const modules = ids.filter((key) => available.has(key))
    if (modules.length) options.push({ id, modules })
  }
  if (customer && (available.has('progress') || available.has('favorites') || available.has('analysis')))
    add('buy', ['pins', 'tools', 'progress', 'favorites', 'analysis'])
  if (available.has('recent')) add('orders', ['tasks', 'progress', 'recent'])
  add('pins', ['pins'])
  return options
}

export function prioritize(layout: Layout, modules: Module[], mobile: boolean): Layout {
  const first = modules.flatMap((id) => {
    const block = layout.blocks.find((b) => b.id === id)
    return block
      ? [{ ...block, hidden: false, fold: id === 'analysis' && block.fold, right: mobile ? block.right : false }]
      : []
  })
  return { ...layout, blocks: [...first, ...layout.blocks.filter((b) => !modules.includes(b.id))] }
}

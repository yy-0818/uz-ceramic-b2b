type Sheet = {
  no: number
  name: string
  groups: { g: string; lv?: string }[]
  count?: number
  models: Record<string, number>
}
type Item = {
  model: string
  stock_group: string | null
  auto: boolean | null
  manual: boolean | null
  levels: number
  colors: [string, number, number, number][] | null
}
export type InventoryInspectionReport = {
  allowed: boolean
  synced: string | null
  groups: string[]
  sheets?: Sheet[]
  rows: Item[]
}

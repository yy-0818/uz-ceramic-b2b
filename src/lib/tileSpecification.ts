const series = {
  '12': { width: 600, height: 1200, packs: [2, 3] },
  '60': { width: 600, height: 600, packs: [4] },
  '36': { width: 300, height: 600, packs: [8] },
} as const

export type TileSpecification = { width: number; height: number; pieces?: number }

export function tileSpecification(category: string, model: string, boxArea: number): TileSpecification | undefined {
  const code = category.trim().match(/^(12|60|36)(?!\d)/)?.[1] ?? model.trim().match(/^[a-z]*(12|60|36)(?!\d)/i)?.[1]
  if (!code) return
  const { width, height, packs } = series[code as keyof typeof series]
  // A carton count never determines how many faces are in a product photograph.
  const pieces = packs.find((n) => Math.abs((n * width * height) / 1e6 - boxArea) < 0.0001)
  return { width, height, pieces }
}

export const minTileEdge = 50
export function boundedEdge(raw: string, max: number, previous: number) {
  const n = Number(raw)
  return !raw.trim() || !Number.isFinite(n) ? previous : Math.max(minTileEdge, Math.min(max, Math.round(n)))
}

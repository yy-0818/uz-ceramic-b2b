export interface MatchProduct {
  id: string
  model: string
  image_url?: string | null
}
export interface CatalogImageMatch {
  productId: string
  model: string
  rank: number
  reason: string
  source: string
}
export interface ImageLinkPlan {
  productId: string
  model: string
  previousUrl: string | null
  status: string
  assetId: string | null
  candidates: (CatalogImageMatch & { assetId: string })[]
}
export function normalizeModel(value: string): string
export function catalogImageMatches(paths: string[], products: MatchProduct[]): CatalogImageMatch[]
export function planProductImageLinks(
  assets: { id: string; sources: { path: string }[] }[],
  products: MatchProduct[],
): ImageLinkPlan[]

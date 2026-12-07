// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { catalogImageMatches, planProductImageLinks } from '@/lib/productImageMatching.mjs'
const products = [
  { id: 'one', model: 'A12GL101', image_url: null },
  { id: 'two', model: '12F010400001369', image_url: null },
  { id: 'three', model: 'A12F004', image_url: null },
  { id: 'four', model: 'A12F004清仓', image_url: null },
  { id: 'five', model: 'Y12F902', image_url: null },
]
const asset = (id: string, paths: string[]) => ({ id, sources: paths.map((path) => ({ path })) })
describe('production catalog matching', () => {
  it('matches actual multi-letter classifications and prefixed factory numbers', () => {
    expect(catalogImageMatches(['A12GL101-单板.jpg'], products)[0]).toMatchObject({ productId: 'one', rank: 1 })
    expect(catalogImageMatches(['010400001369.jpg'], products)[0]).toMatchObject({ productId: 'two', rank: 2 })
  })
  it('never confuses a longer alphanumeric model or infers clearance variants', () => {
    expect(catalogImageMatches(['A12F0048.jpg'], products)).toHaveLength(0)
    expect(catalogImageMatches(['A12F004.jpg'], products).map((m) => m.productId)).toEqual(['three'])
  })
  it('rejects ambiguous factory numbers and directly matches filename aliases', () => {
    expect(
      catalogImageMatches(['010400001369.jpg'], [...products, { id: 'other', model: '12J010400001369' }]),
    ).toHaveLength(0)
    const plan = planProductImageLinks([asset('a', ['A12F004=Y12F902.jpg'])], products)
    expect(plan.find((p) => p.productId === 'three')?.status).toBe('ready')
    expect(plan.find((p) => p.productId === 'five')?.status).toBe('ready')
  })
  it('keeps the exact filename first and includes every design in the gallery', () => {
    const assets = [asset('exact', ['A12F004.jpg']), asset('other', ['A12F004-设计.jpg'])]
    expect(planProductImageLinks(assets, products).find((p) => p.productId === 'three')?.assetId).toBe('exact')
    assets.push(asset('duplicate', ['folder/A12F004.jpg']))
    expect(planProductImageLinks(assets, products).find((p) => p.productId === 'three')?.assetIds).toEqual([
      'exact',
      'duplicate',
      'other',
    ])
    expect(planProductImageLinks(assets, [{ id: 'three', model: 'A12F004', image_url: 'current.jpg' }])[0].status).toBe(
      'preserve_existing',
    )
  })
  it('expands generated galleries while preserving the primary and unrelated manual images', () => {
    const id = 'a'.repeat(64)
    const url = `https://cdn/assets/v1/${id}/detail.webp`
    const assets = [asset(id, ['A12F004.jpg']), asset('b'.repeat(64), ['A12F004-纹理.jpg'])]
    const plan = planProductImageLinks(assets, [{ id: 'three', model: 'A12F004', image_url: url }], {
      expandGallery: true,
    })
    expect(plan[0]).toMatchObject({ status: 'ready', assetId: id, assetIds: [id, 'b'.repeat(64)] })
    expect(
      planProductImageLinks(assets, [{ id: 'three', model: 'A12F004', image_url: 'manual.jpg' }], {
        expandGallery: true,
      })[0].status,
    ).toBe('preserve_existing')
  })
  it('blocks Unicode model collisions', () => {
    const plan = planProductImageLinks(
      [asset('exact', ['A12F004.jpg'])],
      [
        { id: 'a', model: 'A12F004' },
        { id: 'b', model: 'Ａ１２Ｆ００４' },
      ],
    )
    expect(plan.every((p) => p.status === 'ambiguous_model')).toBe(true)
  })
})

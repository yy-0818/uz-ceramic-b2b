import { describe, expect, it } from 'vitest'
import { createTilePreviewLayout, patternFace, tileFaceIndex, tileTextureCrop } from '@/lib/tilePreviewLayout'

describe('shared tile preview layout', () => {
  for (const [width, height] of [
    [600, 600],
    [600, 1200],
    [200, 1200],
  ]) {
    for (const staggered of [false, true]) {
      it(`${width}×${height} ${staggered ? 'staggered' : 'grid'} clips boundaries without overlap or stretching`, () => {
        const layout = createTilePreviewLayout(width, height, 4, staggered)
        expect(layout.width).toBe(4 * width + 12)
        expect(layout.height).toBe(4 * height + 12)
        expect(layout.tiles).toHaveLength(staggered ? 18 : 16)
        for (const tile of layout.tiles) {
          expect(tile.x).toBeGreaterThanOrEqual(0)
          expect(tile.y).toBeGreaterThanOrEqual(0)
          expect(tile.x + tile.width).toBeLessThanOrEqual(layout.width)
          expect(tile.y + tile.height).toBeLessThanOrEqual(layout.height)
          expect(tile.offsetX + tile.width).toBeLessThanOrEqual(width)
          expect(tile.offsetY + tile.height).toBeLessThanOrEqual(height)
          expect(tile.width).toBeGreaterThan(0)
          const neighbours = layout.tiles.filter((other) => other !== tile && other.y === tile.y)
          for (const other of neighbours) {
            expect(tile.x + tile.width <= other.x || other.x + other.width <= tile.x).toBe(true)
          }
        }
        for (const y of [...new Set(layout.tiles.map((tile) => tile.y))]) {
          const row = layout.tiles.filter((tile) => tile.y === y).sort((a, b) => a.x - b.x)
          expect(row[0].x).toBe(0)
          expect(row.at(-1)!.x + row.at(-1)!.width).toBe(layout.width)
          for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x - row[i - 1].width).toBe(4)
          if (staggered && row.length === 5) expect(row[0].offsetX).toBeGreaterThan(0)
        }
      })
    }
  }
  it('keeps physical joint width independent of tile proportions', () => {
    const square = createTilePreviewLayout(600, 600, 8, false)
    const plank = createTilePreviewLayout(200, 1200, 8, false)
    expect(square.tiles[1].x - square.tiles[0].width).toBe(8)
    expect(plank.tiles[1].x - plank.tiles[0].width).toBe(8)
  })
  it.each([
    [NaN, 600, 4],
    [0, 600, 4],
    [600, -1, 4],
    [600, 600, 0],
    [600, 600, 9],
  ])('rejects invalid size and joint width: %s, %s, %s', (w, h, gap) => {
    expect(() => createTilePreviewLayout(w, h, gap, false)).toThrow(RangeError)
  })
})

describe('texture cover cropping', () => {
  it('preserves physical aspect ratio and supports deliberate edge crops', () => {
    const left = tileTextureCrop(1200, 600, 0.5, 1, 0, 0.5)
    const right = tileTextureCrop(1200, 600, 0.5, 1, 1, 0.5)
    expect(left).toEqual({ x: 0, y: 0, width: 300, height: 600 })
    expect(right).toEqual({ x: 900, y: 0, width: 300, height: 600 })
  })
  it('zooms around the chosen position without reaching outside the source image', () => {
    const crop = tileTextureCrop(800, 1200, 2, 2, 1, 1)
    expect(crop.width / crop.height).toBe(2)
    expect(crop.x + crop.width).toBe(800)
    expect(crop.y + crop.height).toBe(1200)
  })
})

it('offsets four-face sheets across rows and preserves placement when grout changes', () => {
  for (const staggered of [true, false]) {
    const pattern = (gap: number) => {
      const layout = createTilePreviewLayout(600, 1200, gap, staggered)
      return layout.tiles.map((_, index) => tileFaceIndex(layout, index, 4))
    }
    expect(pattern(1)).toEqual(pattern(8))
    expect(pattern(4).slice(0, 4)).toEqual([0, 1, 2, 3])
    expect(pattern(4)[staggered ? 5 : 4]).toBe(1)
  }
})

it('distributes all nine textures across the room without mirrored repeats at the origin', () => {
  const row = Array.from({ length: 9 }, (_, i) => patternFace(i - 4, 0, 9))
  expect(new Set(row).size).toBe(9)
  expect(patternFace(-1, 0, 9)).toBe(8)
  expect(patternFace(0, 1, 9)).not.toBe(patternFace(0, 0, 9))
})

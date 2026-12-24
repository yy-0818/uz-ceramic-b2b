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

describe('texture orientation and manual zoom', () => {
  it.each([
    [1200, 600, 0.5, true],
    [600, 1200, 2, true],
    [1200, 600, 2, false],
    [600, 1200, 0.5, false],
    [600, 600, 1, false],
    [790, 402, 0.5, true],
  ] as const)('keeps all of %i × %i at ratio %f', (width, height, ratio, rotate) => {
    expect(tileTextureCrop(width, height, ratio, 1, 0, 1)).toEqual({ x: 0, y: 0, width, height, rotate })
  })
  it('uses the display axes for zoom after rotation', () => {
    expect(tileTextureCrop(1200, 600, 0.5, 2, 1, 0)).toEqual({ x: 600, y: 300, width: 600, height: 300, rotate: true })
    expect(tileTextureCrop(1200, 600, 2, 2, 0, 1)).toEqual({ x: 0, y: 300, width: 600, height: 300, rotate: false })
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

describe('random paving', () => {
  it.each([2, 3, 4, 9, 81])('uses all %i faces once per run, including negative columns', (count) => {
    const run = (seed: number) =>
      Array.from({ length: 6 }, (_, row) =>
        Array.from({ length: count }, (_, i) => patternFace(i - count, row, count, seed)),
      )
    const first = run(2468)
    for (const row of first)
      expect(row.slice().sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, i) => i))
    expect(first).toEqual(run(2468))
    expect(first).not.toEqual(run(12345))
  })
  it('preserves the shuffle across joint edits and keeps single faces unchanged', () => {
    const board = (gap: number, seed: number) => {
      const layout = createTilePreviewLayout(600, 1200, gap, true, seed)
      return layout.tiles.map((_, i) => tileFaceIndex(layout, i, 4))
    }
    expect(board(1, 456)).toEqual(board(8, 456))
    expect(board(1, 456)).not.toEqual(board(1, 0))
    expect(patternFace(-1, 2, 1, 456)).toBe(0)
  })
})

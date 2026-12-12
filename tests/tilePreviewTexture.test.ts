import { describe, expect, it } from 'vitest'
import { catalogTextureRows } from '@/lib/tilePreviewTexture'

const width = 240
const height = 400

function catalogSample(bandHeight: number, background: number, ink?: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4
      const inBand = y >= height - bandHeight
      const letter = ink !== undefined && y >= height - bandHeight + 1 && y < height - 1 && x % 4 < 2
      const value = !inBand ? 178 : letter && x >= 90 && x < 120 ? ink : background
      data.set([value, value, value, 255], index)
    }
  }
  return { data, width, height, colorSpace: 'srgb' }
}

describe('catalog caption detection', () => {
  it.each([
    [8, 0, 242],
    [23, 249, 21],
    [50, 0, 242],
  ])('crops a %i-row footer with background %i and ink %i', (rows, background, ink) => {
    expect(catalogTextureRows(catalogSample(rows, background, ink))).toBe(height - rows)
  })

  it.each([0, 249])('preserves an unlettered edge of shade %i', (background) => {
    expect(catalogTextureRows(catalogSample(18, background))).toBe(height)
  })

  it('preserves a two-pixel high-contrast seam', () => {
    expect(catalogTextureRows(catalogSample(2, 0, 242))).toBe(height)
  })
})

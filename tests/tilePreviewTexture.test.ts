import { describe, expect, it } from 'vitest'
import { catalogTextureRows } from '@/lib/tilePreviewTexture'

const width = 240
const height = 400

function catalogSample(
  bandHeight: number,
  background: number,
  ink?: number | [number, number, number],
  trim = 0,
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4
      const inBand = y >= height - bandHeight
      const letter = ink !== undefined && y >= height - bandHeight + 1 && y < height - 1 && x % 4 < 2
      const value = !inBand ? 178 : y >= height - trim ? 255 : letter && x >= 90 && x < 120 ? ink : background
      data.set(typeof value === 'number' ? [value, value, value, 255] : [...value, 255], index)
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

  it('crops a black footer with saturated green lettering and a thin white export border', () => {
    expect(catalogTextureRows(catalogSample(50, 0, [0, 212, 0], 3))).toBe(height - 50)
  })

  it.each([0, 249])('preserves an unlettered edge of shade %i', (background) => {
    expect(catalogTextureRows(catalogSample(18, background))).toBe(height)
  })

  it('preserves a two-pixel high-contrast seam', () => {
    expect(catalogTextureRows(catalogSample(2, 0, 242))).toBe(height)
  })
})

it('removes a white caption with faint print and a colored export frame', () => {
  const image = catalogSample(30, 245, 164)
  for (let y = height - 30; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y >= height - 4 || x < 2 || x >= width - 2) image.data.set([12, 175, 188, 255], (y * width + x) * 4)
    }
  }
  expect(catalogTextureRows(image)).toBe(height - 30)
})

it('does not treat the vertical frame alone as lettering', () => {
  const image = catalogSample(30, 245)
  for (let y = height - 30; y < height; y++) {
    for (const x of [0, width - 1]) image.data.set([12, 175, 188, 255], (y * width + x) * 4)
  }
  expect(catalogTextureRows(image)).toBe(height)
})

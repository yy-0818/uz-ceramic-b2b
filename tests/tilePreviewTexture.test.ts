import { describe, expect, it } from 'vitest'
import {
  catalogStripColumns,
  catalogTextureRows,
  repeatsInThirds,
  previewPixelRatio,
  previewTextureEdge,
} from '@/lib/tilePreviewTexture'

const width = 240
const height = 400

describe('catalog sheets with continuous texture', () => {
  const empty = { length: 768, seams: [] }
  it.each([
    [1130, 1048, 3],
    [907, 786, 4],
    [419, 348, 9],
    [374, 349, 9],
  ])('recognizes the printed strip on a 1600 × %i sheet', (height, sourceHeight, count) => {
    const axis = catalogStripColumns(empty, 1600, height, sourceHeight)
    expect(axis.seams).toHaveLength(count - 1)
    expect(axis.seams[0].at).toBeCloseTo(axis.length / count)
  })

  it('keeps ordinary landscape slabs, unlabelled photographs and measured guides intact', () => {
    expect(catalogStripColumns(empty, 1600, 923, 800)).toBe(empty)
    expect(catalogStripColumns(empty, 1600, 1048, 1048)).toBe(empty)
    expect(catalogStripColumns(empty, 1600, 1148, 1048)).toBe(empty)
    const pair = { length: 768, seams: [{ at: 384, inset: 3 }] }
    expect(catalogStripColumns(pair, 1600, 1130, 1048)).toBe(pair)
  })

  it('fills the missing joins on a nine-face sheet with only two visible transitions', () => {
    const thirds = {
      length: 768,
      seams: [
        { at: 256, inset: 2 },
        { at: 512, inset: 2 },
      ],
    }
    expect(catalogStripColumns(thirds, 1600, 374, 349).seams).toHaveLength(8)
    expect(catalogStripColumns(thirds, 1600, 1130, 1048)).toBe(thirds)
  })
})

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
    [26, 26, 225],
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

  it('handles a white footer on white stone only when the caption position and density match', () => {
    const image = catalogSample(30, 255, 14)
    image.data.fill(255, 0, width * (height - 30) * 4)
    expect(catalogTextureRows(image)).toBe(height - 30)
    image.data.fill(255)
    expect(catalogTextureRows(image)).toBe(height)
  })
})

it('requires a two-axis repeat before splitting an unframed 3 × 3 grid', () => {
  const image = catalogSample(0, 0)
  expect(repeatsInThirds(image, 300)).toBe(false)
  for (let y = 0; y < 300; y++) {
    for (let x = 0; x < width; x++) image.data[(y * width + x) * 4 + 1] = (x % 80) + Math.floor(y / 2)
  }
  expect(repeatsInThirds(image, 300)).toBe(false)
  for (let y = 0; y < 300; y++) {
    for (let x = 0; x < width; x++) image.data[(y * width + x) * 4 + 1] = (x % 80) + (y % 100)
  }
  expect(repeatsInThirds(image, 300)).toBe(true)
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

it('removes the white model strip even when most of the marble is near white', () => {
  const image = catalogSample(24, 255, 36)
  for (let i = 0; i < width * (height - 24); i++) {
    image.data.set([240, 243, 242, 255], 4 * i)
  }
  expect(catalogTextureRows(image)).toBe(height - 24)
})

it('removes a dense white alias on black even across wide letter strokes', () => {
  const image = catalogSample(30, 0)
  for (let y = height - 29; y < height - 1; y++) {
    for (let x = 26; x < 214; x++) {
      if (x % 10 < 6) image.data.set([235, 235, 235, 255], (y * width + x) * 4)
    }
  }
  expect(catalogTextureRows(image)).toBe(height - 30)
})

it('allocates enough pixels for nine 2:1 faces while bounding mobile GPU usage', () => {
  const edge = previewTextureEdge(9, 2, true)
  expect(edge).toBeGreaterThanOrEqual(854)
  expect(edge).toBe(previewTextureEdge(9, 0.5, true))
  expect((edge * edge * 9) / 2).toBeLessThanOrEqual(2048 ** 2)
  expect(previewTextureEdge(1, 1, false)).toBe(2560)
  expect(previewPixelRatio(390, 844, true, 3)).toBe(2.5)
  expect(previewPixelRatio(3840, 2160, false, 2) ** 2 * 3840 * 2160).toBeLessThanOrEqual(4200001)
})

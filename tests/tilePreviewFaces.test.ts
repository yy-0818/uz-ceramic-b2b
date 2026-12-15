import { describe, expect, it } from 'vitest'
import { detectFaceGrid, detectFaceAxis, tileFaces } from '@/lib/tilePreviewFaces'

function sample(width: number, height: number, shade: (x: number, y: number) => number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = shade(x, y)
      data.set([value, value, value, 255], (y * width + x) * 4)
    }
  }
  return { data, width, height, colorSpace: 'srgb' }
}

describe('catalog tile faces', () => {
  it.each([
    [2, 2],
    [3, 1],
    [6, 1],
    [9, 1],
  ])('separates %i columns × %i rows and excludes the seam pixels', (columns, rows) => {
    const width = 90 * columns
    const height = 60 * rows
    const image = sample(width, height, (x, y) => (x % 90 === 0 || y % 60 === 0 ? 10 : 180 + ((x + y) % 15)))
    const horizontal = detectFaceAxis(image, height, true)
    const vertical = detectFaceAxis(image, height, false)
    expect(horizontal.seams.map((seam) => seam.at)).toEqual(Array.from({ length: columns - 1 }, (_, i) => 90 * (i + 1)))
    expect(vertical.seams).toHaveLength(rows - 1)
    const faces = tileFaces(horizontal, vertical, width, height)
    expect(faces).toHaveLength(rows * columns)
    expect(faces[0].x + faces[0].width).toBeLessThan(90)
    expect(faces[1].x).toBeGreaterThan(90)
  })

  it('recognizes three unframed portrait faces after resampling a sheet like J12G955', () => {
    const image = sample(768, 596, (x, y) => {
      const shades = [190, 222, 175]
      const i = Math.floor(x / 256)
      const shade = x % 256 === 0 && i ? (shades[i] + shades[i - 1]) / 2 : shades[i]
      return y < 240 ? 211 : shade + ((x + y) % 3)
    })
    const columns = detectFaceAxis(image, 596, true, 1600 / 1057)
    const faces = tileFaces(columns, detectFaceAxis(image, 596, false), 1600, 1057)
    expect(faces).toHaveLength(3)
    for (const face of faces) {
      expect(face.width / face.height).toBeCloseTo(0.5, 1)
      for (const split of [1600 / 3, 3200 / 3]) expect(face.x > split || face.x + face.width < split).toBe(true)
    }
  })

  it('does not cut a single stone slab with only one abrupt edge or a gradual gradient', () => {
    const image = sample(600, 400, (x, y) => 100 + Math.floor(x / 12) + (x > 200 ? 42 : 0) + (y % 20))
    expect(detectFaceAxis(image, 400, true, 1.5).seams).toEqual([])
  })

  it('recognizes faint aligned edges but leaves short isolated marks alone', () => {
    const pale = sample(600, 400, (x, y) => 220 + Math.floor(x / 200) * 3 + (y % 7))
    const marks = sample(600, 400, (x, y) => (y < 50 && (x === 200 || x === 400) ? 0 : 223))
    expect(detectFaceAxis(pale, 400, true, 1.5).seams).toHaveLength(2)
    expect(detectFaceAxis(marks, 400, true, 1.5).seams).toEqual([])
  })

  it('recognizes a long borderless strip with three regular joins', () => {
    const image = sample(480, 80, (x) => [125, 165, 105, 145][Math.floor(x / 120)])
    expect(detectFaceAxis(image, 80, true, 6).seams.map((seam) => seam.at)).toEqual([120, 240, 360])
    expect(detectFaceAxis(image, 80, true, 1).seams).toHaveLength(0)
  })

  it('leaves a diagonal vein intact and allows an explicit four-column split', () => {
    const image = sample(480, 80, (x, y) => (Math.abs(x - 215 - y) <= 1 ? 40 : 160))
    const columns = detectFaceAxis(image, 80, true, 6)
    const rows = detectFaceAxis(image, 80, false)
    expect(tileFaces(columns, rows, 480, 80)).toEqual([{ x: 0, y: 0, width: 480, height: 80 }])
    expect(tileFaces(columns, rows, 480, 80, 4, 1).map((face) => face.x)).toEqual([0, 121, 241, 361])
  })
})

it('excludes a cyan separator of equal brightness and the outer frame on both axes', () => {
  const image = sample(380, 336, () => 42)
  for (let x = 0; x < image.width; x++) image.data.set([0, 56, 56, 255], (168 * image.width + x) * 4)
  const faces = tileFaces(detectFaceAxis(image, 336, true), detectFaceAxis(image, 336, false), 380, 336)
  expect(faces).toHaveLength(2)
  expect(faces[0].y + faces[0].height).toBeLessThan(168)
  expect(faces[1].y).toBeGreaterThan(168)
  expect(faces[0].x).toBeGreaterThan(0)
  expect(faces[0].x + faces[0].width).toBeLessThan(380)
})

it('splits nine faces when thin white columns blend into alternating light stone', () => {
  const image = sample(300, 180, (x, y) => {
    if (y === 60 || y === 120) return 255
    if (x === 100 || x === 200) return 235
    return x > 100 && x < 200 && y % 2 === 0 ? 232 : 155
  })
  const columns = detectFaceAxis(image, 180, true)
  const rows = detectFaceAxis(image, 180, false)
  const faces = tileFaces(columns, rows, 300, 180)
  expect(faces).toHaveLength(9)
  for (const face of faces) {
    for (const x of [100, 200]) expect(face.x > x || face.x + face.width < x).toBe(true)
    for (const y of [60, 120]) expect(face.y > y || face.y + face.height < y).toBe(true)
  }
})

it('does not infer columns from three rows alone or one partial guide', () => {
  const image = sample(300, 180, (x, y) => {
    if (y === 60 || y === 120 || x === 100) return 255
    return x < 200 ? 140 : 200
  })
  expect(detectFaceAxis(image, 180, true).seams).toEqual([])
  expect(detectFaceAxis(image, 180, false).seams).toHaveLength(2)
})

it.each([true, false])('detects faint perpendicular joins on a captioned 3×3 sheet, landscape=%s', (landscape) => {
  const image = sample(768, 612, (x, y) => {
    const col = Math.floor(x / 256),
      row = Math.floor(y / 204)
    return 25 + col * (landscape ? 18 : 4) + row * (landscape ? 4 : 18) + ((x + y) % 2)
  })
  const { columns, rows } = detectFaceGrid(image, 612, landscape ? 1.94 : 1 / 1.94)
  expect(tileFaces(columns, rows, 1600, 824)).toHaveLength(9)
})
it('keeps a strip with three columns and one horizontal vein intact', () => {
  const image = sample(768, 612, (x, y) => 25 + Math.floor(x / 256) * 18 + (y > 206 ? 6 : 0))
  expect(detectFaceGrid(image, 612, 1.94).rows.seams).toHaveLength(0)
})

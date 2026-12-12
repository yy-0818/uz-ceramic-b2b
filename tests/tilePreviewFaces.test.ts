import { describe, expect, it } from 'vitest'
import { detectFaceAxis, tileFaces } from '@/lib/tilePreviewFaces'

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

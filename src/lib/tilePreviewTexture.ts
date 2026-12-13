import { tileTextureCrop } from './tilePreviewLayout'
import { detectFaceAxis, type TileFace } from './tilePreviewFaces'

export interface TextureOptions {
  face: TileFace
  ratio: number
  maxEdge: number
  zoom: number
  x: number
  y: number
}
/** Locate catalog captions in the bottom 30%, using both the band and its lettering. */
export function catalogTextureRows({ data, width, height }: ImageData) {
  const minimum = Math.max(3, Math.ceil(height * 0.008))
  const borderLimit = Math.max(2, Math.floor(height * 0.025))
  const firstRow = Math.floor(height * 0.7)

  for (const darkBand of [true, false]) {
    let y = height - 1
    let bandRows = 0
    let lettering = 0
    let letterRows = 0
    for (; y >= firstRow; y--) {
      let background = 0
      let ink = 0
      const margin = Math.floor(width * 0.02)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const brightest = Math.max(data[i], data[i + 1], data[i + 2])
        const darkest = Math.min(data[i], data[i + 1], data[i + 2])
        const black = brightest <= 18
        const white = darkest >= 232

        if (data[i + 3] < 250) continue
        if (darkBand ? black : white) background++
        // Channel contrast includes saturated lettering (e.g. green on black).
        if (x >= margin && x < width - margin && (darkBand ? brightest >= 80 : darkest <= 175)) ink++
      }
      // Allow a thin export frame of any color before the caption.
      if (!bandRows && height - 1 - y < borderLimit && background < width * 0.72) continue
      if (background < width * 0.72) break
      bandRows++
      if (ink >= 2 && ink <= width * 0.28) {
        lettering += ink
        letterRows++
      }
    }
    // Require a visible transition into the tile as well as contrasting strokes.
    if (y >= firstRow && bandRows >= minimum && letterRows >= 2 && lettering >= width * 0.03) return y + 1
  }
  return height
}

export function analyzeTilePreviewImage(image: HTMLImageElement, catalog: boolean) {
  const sample = document.createElement('canvas')
  sample.width = Math.min(768, image.naturalWidth)
  sample.height = Math.min(640, image.naturalHeight)
  const context = sample.getContext('2d')
  if (!context) throw new Error('Canvas unavailable')
  context.drawImage(image, 0, 0, sample.width, sample.height)
  const pixels = context.getImageData(0, 0, sample.width, sample.height)
  const rows = catalog ? catalogTextureRows(pixels) : sample.height
  // Stay above the resampled boundary so compressed edges never tile.
  const textureRows = rows === sample.height ? rows : Math.max(1, rows - 2)
  const sourceHeight =
    rows === sample.height
      ? image.naturalHeight
      : Math.max(1, Math.floor((textureRows / sample.height) * image.naturalHeight))
  const { data } = pixels
  let brightness = 0
  let count = 0
  for (let y = 2; y < textureRows; y += 4) {
    for (let x = 2; x < sample.width; x += 4) {
      const i = (y * sample.width + x) * 4
      const alpha = data[i + 3] / 255
      brightness += alpha * (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) + (1 - alpha) * 255
      count++
    }
  }
  const aspect = image.naturalWidth / sourceHeight
  const columns = catalog ? detectFaceAxis(pixels, textureRows, true, aspect) : { length: sample.width, seams: [] }
  const tileRows = catalog ? detectFaceAxis(pixels, textureRows, false, 1 / aspect) : { length: rows, seams: [] }
  return { sourceHeight, columns, rows: tileRows, lightTile: count > 0 && brightness / count >= 145 }
}

/** Fill the tile at its physical aspect ratio using only the selected part of the texture. */
export function createTilePreviewTexture(image: HTMLImageElement, options: TextureOptions) {
  const { width: sourceWidth, height: sourceHeight, x, y } = options.face
  if (!sourceWidth || !sourceHeight || !Number.isFinite(options.ratio) || options.ratio <= 0)
    throw new RangeError('Invalid texture dimensions')
  const canvas = document.createElement('canvas')
  const maxEdge = Math.min(options.maxEdge, Math.max(sourceWidth, sourceHeight))
  canvas.width = Math.max(1, Math.round(Math.min(1, options.ratio) * maxEdge))
  canvas.height = Math.max(1, Math.round(Math.min(1, 1 / options.ratio) * maxEdge))
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('Canvas unavailable')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  const crop = tileTextureCrop(sourceWidth, sourceHeight, options.ratio, options.zoom, options.x, options.y)
  context.drawImage(image, x + crop.x, y + crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height)
  return canvas
}

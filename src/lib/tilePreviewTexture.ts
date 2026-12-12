import { tileTextureCrop } from './tilePreviewLayout'

export type TextureFit = 'contain' | 'cover'
export interface TextureOptions {
  sourceHeight: number
  ratio: number
  maxEdge: number
  fit: TextureFit
  zoom: number
  x: number
  y: number
}
/** Find a straight, near-black or near-white footer with contrasting lettering. */
export function catalogTextureRows({ data, width, height }: ImageData) {
  const minimum = Math.max(3, Math.ceil(height * 0.008))
  for (const darkBand of [true, false]) {
    let lettering = 0
    let letterRows = 0
    for (let y = height - 1; y >= Math.floor(height * 0.7); y--) {
      let background = 0
      let ink = 0
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        if (data[i + 3] < 250) continue
        const brightest = Math.max(data[i], data[i + 1], data[i + 2])
        const darkest = Math.min(data[i], data[i + 1], data[i + 2])
        if (darkBand ? brightest <= 18 : darkest >= 232) background++
        if (darkBand ? darkest >= 105 : brightest <= 150) ink++
      }
      if (background < width * 0.72) {
        const start = y + 1
        if (height - start >= minimum && letterRows >= 2 && lettering >= width * 0.045) return start
        break
      }
      if (ink >= 2) {
        lettering += ink
        letterRows++
      }
    }
  }
  return height
}

export function analyzeTilePreviewImage(image: HTMLImageElement, catalog: boolean) {
  const sample = document.createElement('canvas')
  sample.width = Math.min(384, image.naturalWidth)
  sample.height = Math.min(640, image.naturalHeight)
  const context = sample.getContext('2d')
  if (!context) return { sourceHeight: image.naturalHeight, lightTile: false }
  context.drawImage(image, 0, 0, sample.width, sample.height)
  const pixels = context.getImageData(0, 0, sample.width, sample.height)
  const rows = catalog ? catalogTextureRows(pixels) : sample.height
  // Stay above the resampled boundary so compressed edges never tile.
  const sourceHeight =
    rows === sample.height
      ? image.naturalHeight
      : Math.max(1, Math.floor(((rows - 1) / sample.height) * image.naturalHeight))
  const { data } = pixels
  let brightness = 0
  let count = 0
  for (let y = 2; y < rows; y += 4) {
    for (let x = 2; x < sample.width; x += 4) {
      const i = (y * sample.width + x) * 4
      const alpha = data[i + 3] / 255
      brightness += alpha * (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) + (1 - alpha) * 255
      count++
    }
  }
  return { sourceHeight, lightTile: count > 0 && brightness / count >= 145 }
}

/** Keep transparent photos opaque and preserve complete images unless cropping is requested. */
export function createTilePreviewTexture(image: HTMLImageElement, options: TextureOptions) {
  const sourceWidth = image.naturalWidth
  const sourceHeight = options.sourceHeight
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
  if (options.fit === 'contain') {
    const scale = Math.min(canvas.width / sourceWidth, canvas.height / sourceHeight)
    const width = sourceWidth * scale
    const height = sourceHeight * scale
    context.drawImage(
      image,
      0,
      0,
      sourceWidth,
      sourceHeight,
      (canvas.width - width) / 2,
      (canvas.height - height) / 2,
      width,
      height,
    )
  } else {
    const crop = tileTextureCrop(sourceWidth, sourceHeight, options.ratio, options.zoom, options.x, options.y)
    context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height)
  }
  return canvas
}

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
/** Identify a dark catalog caption band by its straight boundary and light lettering. */
export function catalogTextureRows({ data, width, height }: ImageData) {
  let captionStart = height
  let lettering = 0
  for (let y = height - 1; y >= Math.floor(height * 0.68); y--) {
    let dark = 0
    let light = 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const brightest = Math.max(data[i], data[i + 1], data[i + 2])
      if (data[i + 3] >= 250 && brightest <= 16) dark++
      if (data[i + 3] >= 250 && Math.min(data[i], data[i + 1], data[i + 2]) >= 110) light++
    }
    if (dark < width * 0.72) {
      const fraction = (height - captionStart) / height
      return fraction >= 0.04 && fraction <= 0.3 && lettering >= width * 0.12 ? captionStart : height
    }
    captionStart = y
    lettering += light
  }
  return height
}

export function catalogTextureHeight(image: HTMLImageElement) {
  const sample = document.createElement('canvas')
  sample.width = Math.min(384, image.naturalWidth)
  sample.height = Math.min(512, image.naturalHeight)
  const context = sample.getContext('2d')
  if (!context) return image.naturalHeight
  context.drawImage(image, 0, 0, sample.width, sample.height)
  const rows = catalogTextureRows(context.getImageData(0, 0, sample.width, sample.height))
  if (rows === sample.height) return image.naturalHeight
  // Stay above the resampled boundary so the compressed black edge never tiles.
  return Math.max(1, Math.floor(((rows - 1) / sample.height) * image.naturalHeight))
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

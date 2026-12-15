import { productImageUrl } from './productImages'
import { tileTextureCrop } from './tilePreviewLayout'
import { detectFaceGrid, type FaceAxis, type TileFace } from './tilePreviewFaces'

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

  // A white label may blend into pale marble. Retry with a stricter white
  // cutoff only if the usual scan found no transition above the lettering.
  for (const [darkBand, cutoff] of [
    [true, 18],
    [true, 32],
    [false, 232],
    [false, 248],
  ] as const) {
    let y = height - 1
    let bandRows = 0
    let lettering = 0
    let letterRows = 0
    let topOfText = height
    let bottomOfText = 0
    for (; y >= firstRow; y--) {
      let background = 0
      let ink = 0
      let darkEdges = 0
      const margin = Math.floor(width * 0.02)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const brightest = Math.max(data[i], data[i + 1], data[i + 2])
        const darkest = Math.min(data[i], data[i + 1], data[i + 2])

        if (data[i + 3] < 250) continue
        if (darkBand ? brightest <= cutoff : darkest >= cutoff) background++
        if (darkBand && brightest <= cutoff && (x < width * 0.08 || x >= width * 0.92)) darkEdges++
        // Channel contrast includes saturated lettering (e.g. green on black).
        if (x >= margin && x < width - margin && (darkBand ? brightest >= 80 : darkest <= 175)) ink++
      }
      // Long aliases (A60P000=A60F000) can fill most of a scanline.
      // Require black margins and a high-contrast, nearly binary row.
      const dense =
        darkBand && darkEdges >= width * 0.13 && background >= width * 0.32 && background + ink >= width * 0.85
      // Allow a thin export frame of any color before the caption.
      if (!bandRows && height - 1 - y < borderLimit && !dense && background < width * 0.72) continue
      if (!dense && background < width * 0.72) break
      bandRows++
      if (ink >= 2 && (dense || ink <= width * 0.28)) {
        lettering += ink
        letterRows++
        topOfText = y
        bottomOfText = Math.max(bottomOfText, y)
      }
    }
    // Require a visible transition into the tile as well as contrasting strokes.
    if (y >= firstRow && bandRows >= minimum && letterRows >= 2 && lettering >= width * 0.03) return y + 1
    // White-on-white: when there is no boundary, accept only dense lettering
    // centered in the short footer used by the catalog export.
    if (!darkBand && y < firstRow && lettering >= width && letterRows >= height * 0.025) {
      const caption = height - topOfText + (height - 1 - bottomOfText)
      if (Math.abs(caption / height - 0.072) <= 0.008) return height - caption
    }
  }
  return height
}

/** Some catalog sheets deliberately match veins across adjacent faces. The
 * printed footer and the sheet geometry together identify those templates. */
export function catalogStripColumns(axis: FaceAxis, width: number, height: number, sourceHeight: number): FaceAxis {
  const caption = (height - sourceHeight) / sourceHeight
  // Label heights observed on the three, four and nine-face catalog exports.
  if (![0.077, 0.154, 0.202].some((ratio) => Math.abs(caption - ratio) <= 0.008)) return axis
  const aspect = width / sourceHeight
  const count = Math.round(aspect * 2)
  if (![3, 4, 9].includes(count)) return axis
  // Exclude regular 2:1 landscape slabs that look like four portrait tiles.
  if (aspect / count < (count === 3 ? 0.49 : 0.506) || aspect / count > 0.516) return axis
  // Keep measured boundaries. On nine-face strips, every third join is
  // sometimes the only one with enough contrast to survive downsampling.
  if (axis.seams.length && !(count === 9 && axis.seams.length === 2)) return axis
  return evenAxis(axis.length, count)
}

function evenAxis(length: number, count: number): FaceAxis {
  if (length < count * 6) return { length, seams: [] }
  return { length, seams: Array.from({ length: count - 1 }, (_, i) => ({ at: ((i + 1) * length) / count, inset: 2 })) }
}

// On a continuous 3 × 3 sheet, adjacent cells sometimes repeat parts of the
// pattern. Require a better match at one cell than at nearby offsets on BOTH axes.
export function repeatsInThirds({ data, width }: ImageData, height: number) {
  function repeats(vertical: boolean) {
    const length = vertical ? height : width
    const shift = Math.round(length / 3)
    const stride = vertical ? width : 1
    const distance = 12
    const delta = distance * stride * 4
    let aligned = 0
    let nearby = 0
    for (let i = 0; i < length - shift - distance; i += 3) {
      for (let j = 0; j < (vertical ? width : height); j += 3) {
        const a = (vertical ? i * width + j : j * width + i) * 4 + 1
        const b = a + shift * stride * 4
        aligned += Math.abs(data[a] - data[b])
        nearby += Math.abs(data[a] - data[b - delta]) + Math.abs(data[a] - data[b + delta])
      }
    }
    return aligned < 0.9 * (nearby / 2)
  }
  return width >= 120 && height >= 120 && repeats(true) && repeats(false)
}

// Older two-face sheets use a wide white caption (model plus face count)
// on a black footer. A square image with only a short model label is ambiguous.
function hasWideCaption({ data, width, height }: ImageData, rows: number) {
  let left = width,
    right = 0
  for (let y = rows + 2; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 1] < 150) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
    }
  }
  return left > width * 0.04 && right < width * 0.5 && right - left > width * 0.25
}

export function analyzeTilePreviewImage(image: HTMLImageElement, catalog: boolean) {
  const sample = document.createElement('canvas')
  sample.width = Math.min(768, image.naturalWidth)
  sample.height = Math.min(640, image.naturalHeight)
  const context = sample.getContext('2d')
  if (!context) throw new Error('Canvas unavailable')
  context.drawImage(image, 0, 0, sample.width, sample.height)
  let pixels = context.getImageData(0, 0, sample.width, sample.height)
  let rows = catalog ? catalogTextureRows(pixels) : sample.height
  let source: HTMLImageElement | HTMLCanvasElement = image
  let width = image.naturalWidth
  let height = image.naturalHeight
  // An occasional export is stored sideways, with the caption on the left.
  // Keep all crop and texture coordinates in the same upright orientation.
  if (catalog && rows === sample.height && image.naturalWidth < image.naturalHeight * 0.7) {
    context.clearRect(0, 0, sample.width, sample.height)
    context.setTransform(0, -1, 1, 0, 0, sample.height)
    context.drawImage(image, 0, 0, sample.height, sample.width)
    const rotated = context.getImageData(0, 0, sample.width, sample.height)
    const bottom = catalogTextureRows(rotated)
    if (bottom < sample.height) {
      width = image.naturalHeight
      height = image.naturalWidth
      source = document.createElement('canvas')
      source.width = width
      source.height = height
      const upright = source.getContext('2d')!
      upright.setTransform(0, -1, 1, 0, 0, height)
      upright.drawImage(image, 0, 0)
      pixels = rotated
      rows = bottom
    }
  }
  // Stay above the resampled boundary so compressed edges never tile.
  const textureRows = rows === sample.height ? rows : Math.max(1, rows - 2)
  const sourceHeight = rows === sample.height ? height : Math.max(1, Math.floor((textureRows / sample.height) * height))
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
  const aspect = width / sourceHeight
  const grid = catalog ? detectFaceGrid(pixels, textureRows, aspect) : null
  const detected = grid?.columns ?? { length: sample.width, seams: [] }
  let tileRows = grid?.rows ?? { length: rows, seams: [] }
  let columns =
    rows < sample.height && !tileRows.seams.length
      ? catalogStripColumns(detected, width, height, sourceHeight)
      : detected
  if (rows < sample.height && !columns.seams.length && !tileRows.seams.length) {
    const caption = (height - sourceHeight) / sourceHeight
    if (Math.abs(aspect - 2) < 0.06 && repeatsInThirds(pixels, textureRows)) {
      columns = evenAxis(sample.width, 3)
      tileRows = evenAxis(textureRows, 3)
    } else if (Math.abs(aspect - 1) < 0.03 && Math.abs(caption - 0.154) < 0.008 && hasWideCaption(pixels, rows)) {
      tileRows = evenAxis(textureRows, 2)
    }
  }
  return {
    source,
    sourceWidth: width,
    sourceHeight,
    columns,
    rows: tileRows,
    lightTile: count > 0 && brightness / count >= 145,
  }
}

// Limit total texels, not just edge length: a 2:1 tile needs half the
// memory of a square with the same long edge. Never upscale source pixels.
export function previewTextureEdge(count: number, ratio: number, mobile: boolean) {
  const budget = mobile ? 2048 : 2560
  return Math.min(budget, Math.floor(budget / Math.sqrt(count * Math.min(ratio, 1 / ratio))))
}

export function previewPixelRatio(w: number, h: number, mobile: boolean, dpr: number) {
  return Math.min(dpr, mobile ? 2.5 : 2, Math.sqrt((mobile ? 2200000 : 4200000) / (w * h)))
}

// Upgrade the source without redetecting joins. Their coordinates are
// normalized against each axis, including the original caption crop.
export async function sharperPreview(url: string, current: ReturnType<typeof analyzeTilePreviewImage>) {
  const zoom = productImageUrl(url, 'zoom')
  if (!zoom || zoom === productImageUrl(url, 'detail')) return
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = zoom
  try {
    await image.decode()
    const rotated = current.source instanceof HTMLCanvasElement
    const width = rotated ? image.naturalHeight : image.naturalWidth
    const height = rotated ? image.naturalWidth : image.naturalHeight
    const oldHeight = current.source instanceof HTMLCanvasElement ? current.source.height : current.source.naturalHeight
    if (
      width <= current.sourceWidth ||
      width * height > 2560 * 2560 ||
      Math.abs((width * oldHeight) / (height * current.sourceWidth) - 1) > 0.005
    )
      return
    let source: HTMLImageElement | HTMLCanvasElement = image
    if (rotated) {
      source = document.createElement('canvas')
      source.width = width
      source.height = height
      const ctx = source.getContext('2d')
      if (!ctx) return
      ctx.setTransform(0, -1, 1, 0, 0, height)
      ctx.drawImage(image, 0, 0)
    }
    return {
      ...current,
      source,
      sourceWidth: width,
      sourceHeight: Math.round((current.sourceHeight * height) / oldHeight),
    }
  } catch {
    // A missing zoom variant must not interrupt an already usable preview.
    return
  }
}

/** Fill the tile at its physical aspect ratio using only the selected part of the texture. */
export function createTilePreviewTexture(
  image: HTMLImageElement | HTMLCanvasElement,
  options: TextureOptions,
  target?: HTMLCanvasElement,
) {
  const { width: sourceWidth, height: sourceHeight, x, y } = options.face
  if (!sourceWidth || !sourceHeight || !Number.isFinite(options.ratio) || options.ratio <= 0)
    throw new RangeError('Invalid texture dimensions')
  const canvas = target ?? document.createElement('canvas')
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

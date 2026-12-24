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

// Only remove a verified caption. External photos without canvas permission
// still display at their full dimensions.
export function visibleTileFraction(image: HTMLImageElement) {
  if (!image.naturalWidth || !image.naturalHeight) return 1
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(384, image.naturalWidth)
  canvas.height = Math.min(320, image.naturalHeight)
  const ctx = canvas.getContext('2d')
  if (!ctx) return 1
  try {
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return catalogTextureRows(ctx.getImageData(0, 0, canvas.width, canvas.height)) / canvas.height
  } catch {
    return 1
  }
}

export function catalogCors(url?: string | null) {
  return url?.includes('/storage/v1/object/public/') ? 'anonymous' : undefined
}

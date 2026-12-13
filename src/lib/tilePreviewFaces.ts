export interface TileFace {
  x: number
  y: number
  width: number
  height: number
}

export interface FaceAxis {
  length: number
  seams: { at: number; inset: number }[]
}

/** Catalog seams run at a fixed coordinate through most of the orthogonal axis. */
export function detectFaceAxis(pixels: ImageData, tileHeight: number, vertical: boolean, aspect = 1): FaceAxis {
  const length = vertical ? pixels.width : tileHeight
  const across = vertical ? tileHeight : pixels.width
  const radius = Math.max(2, Math.round(length * 0.006))
  const offset = (along: number, cross: number) =>
    (vertical ? cross * pixels.width + along : along * pixels.width + cross) * 4
  const sample = (along: number, cross: number) => {
    const i = offset(along, cross)
    return (pixels.data[i] + 2 * pixels.data[i + 1] + pixels.data[i + 2]) / 4
  }
  // A cyan guide may have the same luminance as the stone after downsampling.
  const chroma = (along: number, cross: number, channel: number) => {
    const i = offset(along, cross)
    return pixels.data[i + channel] - pixels.data[i + 1]
  }
  const colorLine = (at: number, cross: number) => {
    for (let channel = 0; channel <= 2; channel += 2) {
      const mid = chroma(at, cross, channel)
      if (Math.abs(mid) < 20) continue
      const a = mid - chroma(at - radius, cross, channel)
      const b = mid - chroma(at + radius, cross, channel)
      if (Math.abs(a) >= 16 && Math.abs(b) >= 16 && a * b > 0) return true
    }
    return false
  }
  const scores = new Float32Array(length)
  const gridScores = new Float32Array(length)
  const joins = aspect >= 3.5 ? new Float32Array(length) : null
  const first = Math.max(radius, Math.floor((length / 8) * 0.85))
  const margin = Math.floor(across * 0.04)
  for (let at = first; at < length - first; at++) {
    let hits = 0
    let polarity = 0
    let joinHits = 0
    let total = 0
    for (let cross = margin; cross < across - margin; cross += 2) {
      const middle = sample(at, cross)
      const left = sample(at - radius, cross) - middle
      const right = sample(at + radius, cross) - middle
      if ((left >= 12 && right >= 12) || (left <= -12 && right <= -12) || colorLine(at, cross)) hits++
      // A thin resampled rule can blend into the lighter of two adjacent faces.
      // Compare with their mean and require consistent polarity along the rule.
      const contrast = (left + right) / 2
      if (Math.abs(contrast) >= 8) polarity += Math.sign(contrast)
      if (joins) {
        const previous = sample(at - 1, cross)
        const jump = Math.abs(middle - previous)
        const nearby = Math.max(Math.abs(previous - sample(at - 2, cross)), Math.abs(middle - sample(at + 1, cross)))
        if (jump >= 8 && jump >= nearby + 4) joinHits++
      }
      total++
    }
    if (!total) continue
    scores[at] = hits / total
    // Keep some bilateral evidence to reject a plain step between different shades.
    gridScores[at] = hits / total >= 0.35 ? Math.abs(polarity) / total : 0
    if (joins) joins[at] = joinHits / total
  }

  // Every expected split must have a strong line. A single vein cannot explain a multi-column strip.
  const findSeams = (profile: Float32Array, count: number, threshold: number, inset: number) => {
    const seams: FaceAxis['seams'] = []
    for (let index = 1; index < count; index++) {
      const center = Math.round((index * length) / count)
      const tolerance = Math.max(2, Math.round((length / count) * 0.035))
      let best = center
      for (let at = center - tolerance; at <= center + tolerance; at++) {
        if (profile[at] > profile[best]) best = at
      }
      if (!(profile[best] >= threshold)) return []
      seams.push({ at: best, inset })
    }
    return seams
  }
  for (let count = 8; count >= 2; count--) {
    const seams = findSeams(scores, count, 0.72, radius)
    if (seams.length) return { length, seams }
  }
  // Only accept this weaker contrast test for a pair of regularly spaced lines.
  const thirds = findSeams(gridScores, 3, 0.78, radius)
  if (thirds.length) return { length, seams: thirds }
  // Borderless strips must have at least three regularly spaced, abrupt joins.
  // A long image or a single discontinuity alone is insufficient evidence.
  if (joins) {
    for (let count = Math.min(8, Math.floor(aspect / 0.85)); count >= 4; count--) {
      const seams = findSeams(joins, count, 0.62, 1)
      if (seams.length) return { length, seams }
    }
  }
  return { length, seams: [] }
}

function faceSpans(axis: FaceAxis, length: number, count: number, framed: boolean) {
  const seams =
    !count || count === axis.seams.length + 1
      ? axis.seams.map(({ at, inset }) => ({ at: (at * length) / axis.length, inset: (inset * length) / axis.length }))
      : Array.from({ length: count - 1 }, (_, i) => ({
          at: ((i + 1) * length) / count,
          inset: length >= count * 4 ? 1 : 0,
        }))
  // Catalog grids often repeat the guide along the outside of the sheet.
  const inset = framed ? Math.min(length / 32, (Math.max(2, axis.length * 0.006) * length) / axis.length) : 0
  const edges = [{ at: 0, inset }, ...seams, { at: length, inset }]
  return edges.slice(1).map((end, index) => {
    const start = edges[index]
    const offset = start.at + start.inset
    return { offset, length: end.at - end.inset - offset }
  })
}

export function tileFaces(
  xAxis: FaceAxis,
  yAxis: FaceAxis,
  width: number,
  height: number,
  columns = 0,
  rows = 0,
): TileFace[] {
  const framed = xAxis.seams.length > 0 || yAxis.seams.length > 0
  const x = faceSpans(xAxis, width, columns, framed)
  const y = faceSpans(yAxis, height, rows, framed)
  return y.flatMap((row) =>
    x.map((column) => ({ x: column.offset, y: row.offset, width: column.length, height: row.length })),
  )
}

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
  const sample = (along: number, cross: number) => {
    const i = (vertical ? cross * pixels.width + along : along * pixels.width + cross) * 4
    return (pixels.data[i] + 2 * pixels.data[i + 1] + pixels.data[i + 2]) / 4
  }
  const scores = new Float32Array(length)
  const joins = aspect >= 3.5 ? new Float32Array(length) : null
  const first = Math.max(radius, Math.floor((length / 8) * 0.85))
  const margin = Math.floor(across * 0.04)
  for (let at = first; at < length - first; at++) {
    let hits = 0
    let joinHits = 0
    let total = 0
    for (let cross = margin; cross < across - margin; cross += 2) {
      const middle = sample(at, cross)
      const left = sample(at - radius, cross) - middle
      const right = sample(at + radius, cross) - middle
      if ((left >= 12 && right >= 12) || (left <= -12 && right <= -12)) hits++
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

function faceSpans(axis: FaceAxis, length: number, count: number) {
  const seams =
    !count || count === axis.seams.length + 1
      ? axis.seams.map(({ at, inset }) => ({ at: (at * length) / axis.length, inset: (inset * length) / axis.length }))
      : Array.from({ length: count - 1 }, (_, i) => ({
          at: ((i + 1) * length) / count,
          inset: length >= count * 4 ? 1 : 0,
        }))
  const edges = [{ at: 0, inset: 0 }, ...seams, { at: length, inset: 0 }]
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
  const x = faceSpans(xAxis, width, columns)
  const y = faceSpans(yAxis, height, rows)
  return y.flatMap((row) =>
    x.map((column) => ({ x: column.offset, y: row.offset, width: column.length, height: row.length })),
  )
}

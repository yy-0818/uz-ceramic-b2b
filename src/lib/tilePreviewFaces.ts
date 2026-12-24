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

export const MAX_FACE_AXIS = 9

export interface FaceSplit {
  columns: number
  rows: number
}

// After finding one axis, measure the other against a single strip.
// Still require actual aligned edges: a wide slab alone is not a grid.
export function detectFaceGrid(pixels: ImageData, height: number, aspect: number) {
  let columns = detectFaceAxis(pixels, height, true, aspect)
  const rows = detectFaceAxis(pixels, height, false, (columns.seams.length + 1) / aspect)
  if (!columns.seams.length && rows.seams.length && aspect < 1.32) {
    columns = detectFaceAxis(pixels, height, true, aspect * (rows.seams.length + 1))
  }
  return { columns, rows }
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
  const joins = aspect >= 1.32 ? new Float32Array(length) : null
  const contrastProfile = joins && length >= 96 ? new Float32Array(length) : null
  const first = Math.max(radius, Math.floor((length / MAX_FACE_AXIS) * 0.65))
  const margin = Math.floor(across * 0.04)
  for (let at = first; at < length - first; at++) {
    let hits = 0
    let polarity = 0
    let joinHits = 0
    let edgeContrast = 0
    let edgeCoverage = 0
    let total = 0
    for (let cross = margin; cross < across - margin; cross += 2) {
      const middle = sample(at, cross)
      const left = sample(at - radius, cross) - middle
      const right = sample(at + radius, cross) - middle
      // A thin black divider on black marble may be only a few levels
      // darker than its neighbours, but still spans the entire sheet.
      const darkRule = middle < 14 && left >= 5 && right >= 5
      if (darkRule || (left >= 12 && right >= 12) || (left <= -12 && right <= -12) || colorLine(at, cross)) hits++
      // A thin resampled rule can blend into the lighter of two adjacent faces.
      // Compare with their mean and require consistent polarity along the rule.
      const contrast = (left + right) / 2
      if (Math.abs(contrast) >= 8) polarity += Math.sign(contrast)
      if (joins) {
        // Resampling a borderless join can spread the transition over two pixels.
        // Measure how much of the edge is sharper than the stone on either side.
        const before = sample(at - 1, cross)
        const after = sample(at + 1, cross)
        const jump = Math.abs(after - before)
        edgeContrast += Math.min(jump, 32)
        if (jump >= 2) edgeCoverage++
        const nearby =
          (Math.abs(before - sample(at - radius, cross)) + Math.abs(after - sample(at + radius, cross))) / 2
        if (jump >= 5 && jump >= nearby * 1.5 + 2) joinHits++
      }
      total++
    }
    if (!total) continue
    scores[at] = hits / total
    // Keep some bilateral evidence to reject a plain step between different shades.
    gridScores[at] = hits / total >= 0.35 ? Math.abs(polarity) / total : 0
    if (joins) joins[at] = joinHits / total
    if (contrastProfile && edgeCoverage >= total * 0.2) contrastProfile[at] = edgeContrast / total
  }

  // Pale, unframed sheets can have sub-threshold edges. Compare the mean jump
  // to its local background and require every peak to line up within two pixels.
  function alignedEdges(count: number) {
    if (!contrastProfile) return []
    const seams: FaceAxis['seams'] = []
    let strong = 0
    const reach = Math.min(16, Math.floor(length / count / 3))
    if (reach < 8) return []
    for (let index = 1; index < count; index++) {
      const center = Math.round((index * length) / count)
      let background = 0
      for (let distance = 5; distance <= reach; distance++) {
        background += contrastProfile[center - distance] + contrastProfile[center + distance]
      }
      background /= 2 * (reach - 4)
      let best = center
      for (let at = center - 2; at <= center + 2; at++) {
        if (contrastProfile[at] > contrastProfile[best]) best = at
      }
      const peak = contrastProfile[best]
      // A long sheet may contain one pair of very similar faces. Require a
      // detectable step there, and stronger evidence at every other boundary.
      if (peak < 2 || peak < background * 1.02) return []
      if (peak >= background * (count >= 6 ? 1.22 : 1.55) + 0.4) strong++
      seams.push({ at: best, inset: 2 })
    }
    return strong >= seams.length - (count >= 6 ? 1 : 0) ? seams : []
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
  for (let count = Math.min(MAX_FACE_AXIS, Math.floor(length / (radius * 3))); count >= 2; count--) {
    const seams = findSeams(scores, count, 0.72, radius)
    if (seams.length) return { length, seams }
    // Only consider repeated, aligned jumps, never infer splits from aspect alone.
    if (joins && count >= 3 && aspect / count >= 0.44) {
      const edges = findSeams(joins, count, count === 3 ? 0.46 : 0.4, 2)
      if (edges.length) return { length, seams: edges }
      const aligned = alignedEdges(count)
      if (aligned.length) return { length, seams: aligned }
    }
  }
  // Only accept this weaker contrast test for a pair of regularly spaced lines.
  const thirds = length >= 9 * radius ? findSeams(gridScores, 3, 0.78, radius) : []
  if (thirds.length) return { length, seams: thirds }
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

export type ShowroomLayout = FaceSplit & {
  settings?: {
    gap: number
    grout: string
    patternSeed?: number
    staggered: boolean
    reflection: boolean
    size?: { width: number; height: number }
    cropX: number
    cropY: number
    cropZoom: number
  }
}

export const defaultPaving = {
  gap: 4,
  grout: '#b4b0a8',
  staggered: false,
  patternSeed: 0,
  reflection: false,
  cropX: 50,
  cropY: 50,
  cropZoom: 1,
}

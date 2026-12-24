/** Millimetres throughout: the 3D and static previews share these clipped rectangles. */
export interface PreviewTile {
  x: number
  y: number
  width: number
  height: number
  offsetX: number
  offsetY: number
}
export interface TilePreviewLayout {
  width: number
  height: number
  tileWidth: number
  tileHeight: number
  patternSeed?: number
  tiles: PreviewTile[]
}
export function createTilePreviewLayout(
  tileWidth: number,
  tileHeight: number,
  gap: number,
  staggered: boolean,
  patternSeed = 0,
): TilePreviewLayout {
  if (![tileWidth, tileHeight, gap].every(Number.isFinite) || tileWidth < 50 || tileHeight < 50 || gap < 1 || gap > 8) {
    throw new RangeError('Invalid tile dimensions or joint width')
  }
  const width = 4 * tileWidth + 3 * gap
  const height = 4 * tileHeight + 3 * gap
  const tiles: PreviewTile[] = []
  for (let row = 0; row < 4; row++) {
    const shift = staggered && row % 2 ? (tileWidth + gap) / 2 : 0
    for (let col = shift ? -1 : 0; col < 4; col++) {
      const originX = col * (tileWidth + gap) + shift
      const originY = row * (tileHeight + gap)
      const x = Math.max(0, originX)
      const y = Math.max(0, originY)
      const right = Math.min(width, originX + tileWidth)
      const bottom = Math.min(height, originY + tileHeight)
      if (right <= x || bottom <= y) continue
      tiles.push({ x, y, width: right - x, height: bottom - y, offsetX: x - originX, offsetY: y - originY })
    }
  }
  return { width, height, tileWidth, tileHeight, tiles, patternSeed }
}

/** Map a face to the tile before applying user zoom. After a counterclockwise
 * turn, source X runs bottom to top and source Y runs left to right. */
export function tileTextureCrop(
  imageWidth: number,
  imageHeight: number,
  ratio: number,
  zoom: number,
  x: number,
  y: number,
) {
  const aspect = imageWidth / imageHeight
  const rotate = (aspect > 1.05 && ratio < 1) || (aspect < 1 / 1.05 && ratio > 1)
  const width = imageWidth / Math.max(1, zoom)
  const height = imageHeight / Math.max(1, zoom)
  return {
    rotate,
    x: (imageWidth - width) * (rotate ? 1 - y : x),
    y: (imageHeight - height) * (rotate ? x : y),
    width,
    height,
  }
}

/** Keep a stable pattern across grout edits, without repeating four-face sheets in vertical stripes. */
export function tileFaceIndex(layout: TilePreviewLayout, index: number, count: number) {
  if (count <= 1) return 0
  const tile = layout.tiles[index]
  const row = Math.round(tile.y / (layout.tileHeight + (layout.height - 4 * layout.tileHeight) / 3))
  const column = Math.floor((tile.x - tile.offsetX) / (layout.tileWidth + (layout.width - 4 * layout.tileWidth) / 3))
  return patternFace(column, row, count, layout.patternSeed)
}

/** Room grids extend to negative indices on either side of the camera. */
export function patternFace(column: number, row: number, count: number, seed = 0) {
  if (count <= 1) return 0
  if (seed) {
    // Each run of N tiles draws all N faces once. Replay the shuffle for
    // this position only, independent of render order and camera movement.
    const block = Math.floor(column / count)
    const position = column - block * count
    let state = seed ^ Math.imul(block, 73856093) ^ Math.imul(row, 19349663)
    let face = position
    for (let i = 1; i < count; i++) {
      state = Math.imul(state ^ (state >>> 16), 0x45d9f3b) + 0x9e3779b9
      const swap = ((state ^ (state >>> 16)) >>> 0) % (i + 1)
      if (face === i) face = swap
      else if (face === swap) face = i
    }
    return face
  }
  const offset = column + row * (count <= 4 ? 1 : 4)
  return ((offset % count) + count) % count
}

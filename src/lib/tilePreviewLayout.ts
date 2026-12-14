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
  tiles: PreviewTile[]
}
export function createTilePreviewLayout(
  tileWidth: number,
  tileHeight: number,
  gap: number,
  staggered: boolean,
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
  return { width, height, tileWidth, tileHeight, tiles }
}

/** Cover crop, with a user-selected position and zoom; no assumptions about photo content. */
export function tileTextureCrop(
  imageWidth: number,
  imageHeight: number,
  ratio: number,
  zoom: number,
  x: number,
  y: number,
) {
  const width = Math.min(imageWidth, imageHeight * ratio) / zoom
  const height = width / ratio
  return { x: (imageWidth - width) * x, y: (imageHeight - height) * y, width, height }
}

/** Keep a stable pattern across grout edits, without repeating four-face sheets in vertical stripes. */
export function tileFaceIndex(layout: TilePreviewLayout, index: number, count: number) {
  if (count <= 1) return 0
  const tile = layout.tiles[index]
  const row = Math.round(tile.y / (layout.tileHeight + (layout.height - 4 * layout.tileHeight) / 3))
  const column = Math.floor((tile.x - tile.offsetX) / (layout.tileWidth + (layout.width - 4 * layout.tileWidth) / 3))
  return patternFace(column, row, count)
}

/** Room grids extend to negative indices on either side of the camera. */
export function patternFace(column: number, row: number, count: number) {
  if (count <= 1) return 0
  const offset = column + row * (count <= 4 ? 1 : 4)
  return ((offset % count) + count) % count
}

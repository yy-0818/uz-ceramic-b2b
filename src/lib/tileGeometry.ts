import * as T from 'three'
import type { PreviewTile, TilePreviewLayout } from './tilePreviewLayout'

/** A shallow chamfer catches light without pretending to reproduce a measured material. */
export function tileGeometry(tile: PreviewTile, layout: TilePreviewLayout) {
  const w = tile.width / 1000
  const h = tile.height / 1000
  const bevel = 0.0005
  const left = tile.offsetX === 0 ? bevel : 0
  const right = tile.offsetX + tile.width >= layout.tileWidth - 0.01 ? bevel : 0
  const front = tile.offsetY === 0 ? bevel : 0
  const back = tile.offsetY + tile.height >= layout.tileHeight - 0.01 ? bevel : 0
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const geometry = new T.BufferGeometry()
  const top = [
    [left, 0.009, front],
    [left, 0.009, h - back],
    [w - right, 0.009, h - back],
    [w - right, 0.009, front],
  ]
  const rim = [
    [0, 0.0085, 0],
    [0, 0.0085, h],
    [w, 0.0085, h],
    [w, 0.0085, 0],
  ]
  const bottom = [
    [0, 0, 0],
    [0, 0, h],
    [w, 0, h],
    [w, 0, 0],
  ]
  const quad = (points: number[][]) => {
    const start = positions.length / 3
    for (const [x, y, z] of points) {
      positions.push(x, y, z)
      uvs.push((x * 1000 + tile.offsetX) / layout.tileWidth, 1 - (z * 1000 + tile.offsetY) / layout.tileHeight)
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  quad(top)
  geometry.addGroup(0, 6, 0)
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    quad([top[i], rim[i], rim[j], top[j]])
    quad([rim[i], bottom[i], bottom[j], rim[j]])
  }
  geometry.addGroup(6, indices.length - 6, 1)
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

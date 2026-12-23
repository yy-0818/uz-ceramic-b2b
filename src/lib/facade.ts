import type { Finish } from './tileFinish'
import { productImageUrl } from './productImages'
import { tileFaces } from './tilePreviewFaces'
import { analyzeTilePreviewImage, createTilePreviewTexture } from './tilePreviewTexture'
import type { TileSpecification } from './tileSpecification'

export type Sample = { url: string; size?: TileSpecification; finish?: Finish }
export type Elevation = 'front' | 'rear' | 'lobby'
export async function loadImage(url: string) {
  const photo = new Image()
  photo.crossOrigin = 'anonymous'
  photo.src = url
  await photo.decode()
  return photo
}
export async function sample({ url, size, finish = 'satin' }: Sample) {
  const image = await loadImage(productImageUrl(url, 'detail')!)
  const a = analyzeTilePreviewImage(image, true)
  const faces = tileFaces(a.columns, a.rows, a.sourceWidth, a.sourceHeight)
  const { width, height } = size ?? { width: 600, height: 1200 }
  return {
    width,
    height,
    finish,
    tiles: faces
      .slice(0, 6)
      .map((face) =>
        createTilePreviewTexture(a.source, { face, ratio: width / height, maxEdge: 384, x: 0.5, y: 0.5, zoom: 1 }),
      ),
  }
}

export type Swatch = Awaited<ReturnType<typeof sample>>
// Upper-floor bays, in metres. The two end walls have only three slit windows.
export function bays(side: number, level: number) {
  const end = side % 2 === 1
  const count = end ? 3 : side === 0 ? 18 : 15
  const span = end ? 18 : 39.6
  const pitch = span / count
  return Array.from({ length: count }, (_, i) => {
    const tower = side === 0 && i >= 13
    const phase = (i + level * 2) % 5
    const width = end ? 1.05 : tower ? 0.82 : side === 2 ? 0.94 : phase === 0 || phase === 3 ? 1.2 : 0.87
    const offset = side === 0 && !tower ? (phase === 1 ? 0.24 : phase === 4 ? -0.22 : 0) : 0
    return {
      x: (i - (count - 1) / 2) * pitch + offset,
      width,
      accent: end ? i === 1 : side === 2 ? i % 5 === 2 : !tower && (phase === 1 || phase === 3),
    }
  })
}

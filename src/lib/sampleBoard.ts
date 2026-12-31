import { loadImage } from './roomMatch'
import { analyzeTilePreviewImage } from './tilePreviewTexture'
import { tileFaces } from './tilePreviewFaces'
import { tileSpecification } from './tileSpecification'
import type { ProductWithColors } from '@/composables/useProducts'

export function sample(p: ProductWithColors) {
  const spec = tileSpecification(p.category, p.model, p.conversion_rate)
  return {
    id: p.product_id,
    model: p.model,
    size: spec ? spec.width + ' × ' + spec.height + ' mm' : '',
    ratio: spec ? spec.width / spec.height : 0,
    url: p.image_url || p.image_urls?.[0] || '',
  }
}
export type Swatch = ReturnType<typeof sample>
export async function paving(s: Swatch, offset: boolean) {
  const a = analyzeTilePreviewImage(await loadImage(s.url), true)
  const tiles = tileFaces(a.columns, a.rows, a.sourceWidth, a.sourceHeight)
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 540
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#958f86'
  ctx.fillRect(0, 0, 960, 540)
  const ratio = s.ratio || tiles[0].width / tiles[0].height
  const width = 960 / Math.min(10, Math.max(2, Math.round(3.5 / ratio)))
  const height = width / Math.min(5, ratio)
  for (let row = 0; row * height < 540; row++) {
    const shift = offset && row % 2 ? width / 2 : 0
    for (let col = 0; col * width - shift < 960; col++) {
      const f = tiles[(row * 5 + col) % tiles.length]
      const rotate = f.width > f.height !== ratio > 1 && ratio !== 1
      ctx.save()
      ctx.translate(col * width - shift + width / 2, row * height + height / 2)
      if (rotate) ctx.rotate(Math.PI / 2)
      const w = (rotate ? height : width) - 3,
        h = (rotate ? width : height) - 3
      const scale = Math.max(w / f.width, h / f.height)
      ctx.drawImage(
        a.source,
        f.x + (f.width - w / scale) / 2,
        f.y + (f.height - h / scale) / 2,
        w / scale,
        h / scale,
        -w / 2,
        -h / 2,
        w,
        h,
      )
      ctx.restore()
    }
  }
  return canvas
}

export type Choice = { id: string; model: string; size: string; offset: boolean; preview?: HTMLCanvasElement }
export function sheet(items: Choice[], label: string, notice: string, pattern: (offset: boolean) => string) {
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 184 + items.length * 264
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#f7f6f2'
  ctx.fillRect(0, 0, 960, canvas.height)
  ctx.fillStyle = '#095748'
  ctx.font = 'bold 40px sans-serif'
  ctx.fillText('TilePort  /  ' + label, 40, 72, 880)
  items.forEach((item, i) => {
    const y = 116 + i * 264
    ctx.fillStyle = '#e0e6e4'
    ctx.fillRect(40, y, 400, 225)
    if (item.preview) ctx.drawImage(item.preview, 40, y, 400, 225)
    ctx.fillStyle = '#486560'
    ctx.font = '24px sans-serif'
    ctx.fillText('0' + (i + 1) + '   /   ' + pattern(item.offset), 480, y + 54, 425)
    ctx.fillStyle = '#122d29'
    ctx.font = 'bold 36px sans-serif'
    ctx.fillText(item.model, 480, y + 119, 430)
    ctx.font = '26px sans-serif'
    ctx.fillText(item.size, 480, y + 168)
  })
  ctx.fillStyle = '#486560'
  ctx.font = '22px sans-serif'
  ctx.fillText(notice, 40, canvas.height - 32, 880)
  return canvas
}

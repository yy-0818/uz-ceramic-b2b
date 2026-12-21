import type { ProductWithColors } from '@/types/product'
import { productImageUrl } from './productImages'
import { surface } from './tileFinish'
export async function loadImage(url: string) {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  const timeout = setTimeout(() => {
    img.src = ''
  }, 8000)
  try {
    img.src = url
    await img.decode()
    return img
  } finally {
    clearTimeout(timeout)
  }
}
async function sample(p: ProductWithColors) {
  try {
    const img = await loadImage(productImageUrl(p.image_url || p.image_urls?.[0], 'list')!)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 24
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0, 24, 24)
    const pixels = ctx.getImageData(0, 0, 24, 24).data
    const rgb = [0, 0, 0]
    let variation = 0
    for (let i = 0; i < pixels.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        rgb[k] += pixels[i + k] / 576
        if (i % 96) variation += Math.abs(pixels[i + k] - pixels[i + k - 4]) / 3312
        if (i >= 96) variation += Math.abs(pixels[i + k] - pixels[i + k - 96]) / 3312
      }
    }
    return { rgb, variation, finish: surface(p.category, new Map()).finish }
  } catch {
    return undefined
  }
}
export async function recommend(base: ProductWithColors, rows: ProductWithColors[]) {
  const a = await sample(base)
  if (!a) return []
  const candidates = rows.filter((p) => p.product_id !== base.product_id)
  const scores: { p: ProductWithColors; score: number }[] = []
  const n = Math.min(18, candidates.length)
  let index = 0
  async function worker() {
    while (index < n) {
      const p = candidates[Math.floor((index++ * candidates.length) / n)]
      const b = await sample(p)
      if (!b) continue
      const distance = Math.hypot(...a!.rgb.map((v, i) => v - b.rgb[i]))
      const texture = Math.abs(a!.variation - b.variation)
      const finish = a!.finish && b.finish ? (a!.finish === b.finish ? 0 : 12) : 6
      scores.push({ p, score: distance + 2 * texture + finish })
    }
  }
  await Promise.all([worker(), worker(), worker()])
  return scores
    .sort((x, y) => x.score - y.score)
    .slice(0, 3)
    .map((x) => x.p)
}

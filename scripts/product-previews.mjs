/* global document, Image */
// node scripts/product-previews.mjs docs/product-images docs/product-media
// Only store very small colour samples, keyed by immutable asset. No product metadata.
import { chromium } from '@playwright/test'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const files = new Map()
for (const root of process.argv.slice(2)) {
  const dir = join(root, 'assets/v1')
  for (const id of await readdir(dir)) {
    if (!/^[0-9a-f]{64}$/.test(id)) continue
    const prefix = id.slice(0, 16)
    if (files.has(prefix) && files.get(prefix).id !== id) throw new Error('Asset prefix collision')
    files.set(prefix, { id, file: join(dir, id, 'list.webp') })
  }
}
if (!files.size) throw new Error('Pass the local product image directories as arguments')
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.route('http://preview.local/**', async (route) => {
    const key = new URL(route.request().url()).pathname.slice(1)
    if (!key) return route.fulfill({ contentType: 'text/html', body: '<title>Previews</title>' })
    await route.fulfill({ contentType: 'image/webp', body: await readFile(files.get(key).file) })
  })
  await page.goto('http://preview.local/')
  const result = await page.evaluate(async (keys) => {
    const samples = {}
    const c = document.createElement('canvas')
    c.width = c.height = 8
    const ctx = c.getContext('2d', { willReadFrequently: true })
    ctx.imageSmoothingQuality = 'high'
    for (let i = 0; i < keys.length; i += 8) {
      await Promise.all(
        keys.slice(i, i + 8).map(async (key) => {
          const img = new Image()
          img.src = '/' + key
          await img.decode()
          // Skip sheet margins, text and footer when sampling the ceramic colour.
          const w = img.naturalWidth,
            h = img.naturalHeight
          ctx.drawImage(img, 0.06 * w, 0.06 * h, 0.88 * w, 0.77 * h, 0, 0, 8, 8)
          const pixels = ctx.getImageData(0, 0, 8, 8).data
          const tone = [0, 1, 2]
            .map((channel) => {
              const values = Array.from({ length: 64 }, (_, n) => pixels[4 * n + channel])
              return values
                .sort((a, b) => a - b)[32]
                .toString(16)
                .padStart(2, '0')
            })
            .join('')
          samples[key] = tone + ctx.canvas.toDataURL('image/webp', 0.55).split(',')[1]
        }),
      )
    }
    return Object.fromEntries(keys.map((key) => [key, samples[key]]))
  }, Array.from(files.keys()).sort())
  // A browser can embed a full ICC profile in every 8px sample. Keep just
  // the opaque sRGB VP8 chunk in a simple WebP container.
  for (const [key, value] of Object.entries(result)) {
    const bytes = Buffer.from(value.slice(6), 'base64')
    const start = bytes.indexOf('VP8 ')
    if (start < 12) throw new Error('Expected lossy WebP')
    const webp = Buffer.concat([bytes.subarray(0, 12), bytes.subarray(start)])
    webp.writeUInt32LE(webp.length - 8, 4)
    result[key] = value.slice(0, 6) + webp.toString('base64')
  }
  await writeFile('src/assets/product-previews.json', JSON.stringify(result, null, 2) + '\n')
  console.log(files.size, 'previews')
} finally {
  await browser.close()
}

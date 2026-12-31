/* global document, Image */
// Run with node scripts/login-textures.mjs when replacing the public showroom samples.
// Bake the same WebGL face coordinates once so CSS and Three.js can share the decoded images.
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const root = 'src/assets/auth'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage()
  for (const [index, model] of ['12J010400001372', 'A12F097', 'A12F098'].entries()) {
    const source = await readFile(`${root}/${model}.webp`, 'base64')
    for (const width of [512, 1024]) {
      const webp = await page.evaluate(
        async ({ source, width, sheet }) => {
          const image = new Image()
          image.src = 'data:image/webp;base64,' + source
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = width / 2
          const ctx = canvas.getContext('2d')
          ctx.imageSmoothingQuality = 'high'
          if (sheet) {
            // Use the central portrait face on the three-up marble sheet.
            ctx.translate(width, 0)
            ctx.rotate(Math.PI / 2)
            ctx.drawImage(image, 540, 6, 520, 1030, 0, 0, width / 2, width)
          } else ctx.drawImage(image, 8, 6, 1584, 782, 0, 0, width, width / 2)
          return canvas.toDataURL('image/webp', 0.83).split(',')[1]
        },
        { source, width, sheet: index === 0 },
      )
      await writeFile(`${root}/${model}-${width}.webp`, Buffer.from(webp, 'base64'))
    }
  }
} finally {
  await browser.close()
}

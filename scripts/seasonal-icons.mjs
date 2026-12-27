// Run with node scripts/seasonal-icons.mjs after changing the seasonal SVGs.
// Render the four ceramic faces and the same ornaments used in the auth header.
import { readFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

async function art(name, x, y, size) {
  const svg = await readFile(`src/assets/season/${name}.svg`)
  return `<image href="data:image/svg+xml;base64,${svg.toString('base64')}" x="${x}" y="${y}" width="${size}" height="${size}"/>`
}

async function icon(theme, size) {
  const snowy = theme !== 'navruz'
  const ornament = theme === 'winter' ? '' : await art(theme, 297, 66, 166)
  const flake = await art('snowflake', 42, 200, 51)
  const snow = snowy
    ? `
    <g fill="#fff" opacity=".88">
      <circle cx="88" cy="47" r="6"/><circle cx="250" cy="29" r="8"/>
      <circle cx="470" cy="248" r="9"/><circle cx="45" cy="321" r="5"/><circle cx="450" cy="383" r="6"/>
      <circle cx="147" cy="466" r="8"/><circle cx="257" cy="382" r="6"/>
    </g>
    ${flake}
    <g transform="translate(311 154) scale(1.25)">${flake}</g>
    <path fill="url(#ice)" filter="url(#shade)" d="M57 140Q56 95 89 75Q112 46 159 53C186 38 202 61 233 54Q267 51 283 69C308 65 311 95 287 98Q270 101 245 93Q226 87 222 109C217 135 188 130 187 107Q186 93 167 97Q121 90 104 119C95 133 100 164 76 165Q56 165 57 140Z"/>
    <path fill="url(#ice)" filter="url(#shade)" d="M301 74Q319 51 344 57T388 56Q417 49 431 73Q441 92 423 98Q412 103 399 93Q388 83 362 88Q311 97 301 74Z"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="jade" x2=".6" y2="1"><stop stop-color="#226e5c"/><stop offset="1" stop-color="#194f44"/></linearGradient>
    <linearGradient id="tile" x2=".8" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#a3d4c4"/></linearGradient>
    <linearGradient id="sand" x2=".9" y2=".6"><stop stop-color="#f2e4c7"/><stop offset="1" stop-color="#c0ab86"/></linearGradient>
    <linearGradient id="ice" x2=".12" y2="1"><stop offset=".2" stop-color="#fff"/><stop offset=".72" stop-color="#d4f4ff"/><stop offset="1" stop-color="#9acfe8"/></linearGradient>
    <filter id="shade" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="5" stdDeviation="5" flood-color="#042f38" flood-opacity=".42"/></filter>
  </defs>
  <rect x="1" y="1" width="510" height="510" rx="${size === 180 ? 0 : 150}" fill="url(#jade)" stroke="#75ad99" stroke-width="3"/>
  <g fill="url(#tile)">
    <path d="M77 162Q77 77 162 77H217Q243 77 243 103V217Q243 243 217 243H103Q77 243 77 217Z"/>
    <rect x="269" y="77" width="166" height="166" rx="26"/>
    <rect x="77" y="269" width="166" height="166" rx="26"/>
    <path fill="url(#sand)" d="M269 295Q269 269 295 269H409Q435 269 435 295V350Q435 435 350 435H295Q269 435 269 409Z"/>
  </g>
  ${snow}
  <g filter="url(#shade)">${ornament}</g>
  </svg>`
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage()
  for (const theme of ['winter', 'new-year', 'spring-festival', 'navruz']) {
    for (const size of [180, 192, 512]) {
      await page.setViewportSize({ width: size, height: size })
      await page.setContent(`<style>body{margin:0}</style>${await icon(theme, size)}`)
      await page.screenshot({ path: `public/icon-${theme}-${size}.png`, omitBackground: true })
    }
  }
} finally {
  await browser.close()
}

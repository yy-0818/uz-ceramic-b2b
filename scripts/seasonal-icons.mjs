// Run with node scripts/seasonal-icons.mjs. All entry points use this one master drawing.
// A full-bleed touch icon lets iOS apply the device's own corner mask.
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const themes = {
  default: { rim: '#138875', base: '#023a34' },
  winter: { rim: '#22899a', base: '#06384c', art: 'snowflake' },
  'new-year': { rim: '#188270', base: '#072f2b', art: 'new-year' },
  'spring-festival': { rim: '#bd4030', base: '#600f26', art: 'spring-festival' },
  navruz: { rim: '#248959', base: '#074533', art: 'navruz' },
}

// The swept inner corners leave a four-point star in the grout.
const faces = [
  ['ivory', 'M68 173Q68 68 173 68H211Q239 68 239 96V136Q239 239 136 239H96Q68 239 68 211Z'],
  ['foam', 'M273 96Q273 68 301 68H339Q444 68 444 173V211Q444 239 416 239H376Q273 239 273 136Z'],
  ['jade', 'M68 301Q68 273 96 273H136Q239 273 239 376V416Q239 444 211 444H173Q68 444 68 339Z'],
  ['honey', 'M273 376Q273 273 376 273H416Q444 273 444 301V339Q444 444 339 444H301Q273 444 273 416Z'],
]
const gradient = (id, light, dark) =>
  `<linearGradient id="${id}" x1=".2" y1="0" x2=".74" y2="1"><stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient>`

async function icon(theme, size) {
  const { rim, base, art } = themes[theme]
  const touch = size === 180
  const background = `<rect width="512" height="512" rx="${touch ? 0 : 128}"`
  let jewel = ''
  if (art) {
    const motif = await readFile(`src/assets/season/${art}.svg`, 'base64')
    jewel = `<image href="data:image/svg+xml;base64,${motif}" x="270" y="45" width="192" height="192"/>`
  }
  const tiles = faces
    .map(([glaze, d], index) =>
      index === 1 && art
        ? jewel
        : `<path d="${d}" fill="#001f22" opacity=".28" transform="translate(0 7)"/>
  <path d="${d}" fill="url(#${glaze})" stroke="url(#edge)" stroke-width="4"/>`,
    )
    .join('\n  ')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    ${gradient('ground', rim, base)}
    ${gradient('ivory', '#ffffff', '#d9f4e9')}
    ${gradient('foam', '#d4fff5', '#83dfc7')}
    ${gradient('jade', '#a6f3dd', '#53c5af')}
    ${gradient('honey', '#ffe6aa', '#eda84e')}
    <linearGradient id="edge" x2=".3" y2="1"><stop stop-color="white" stop-opacity=".78"/><stop offset=".55" stop-color="white" stop-opacity=".1"/><stop offset="1" stop-color="white" stop-opacity=".38"/></linearGradient>
    <radialGradient id="light" cx="0" cy="0" r="1"><stop stop-color="#fff" stop-opacity=".14"/><stop offset=".75" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>
  ${background} fill="url(#ground)"/>
  ${background} fill="url(#light)"/>
  ${touch ? '' : '<rect x="3" y="3" width="506" height="506" rx="125" fill="none" stroke="url(#edge)" stroke-width="6" opacity=".45"/>'}
  ${tiles}
  <path fill="url(#honey)" d="M256 210Q262 250 302 256Q262 262 256 302Q250 262 210 256Q250 250 256 210"/>
</svg>\n`
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage()
  for (const theme of Object.keys(themes)) {
    for (const size of [180, 192, 512]) {
      const file = `public/icon-${theme === 'default' ? '' : theme + '-'}${size}`
      const svg = await icon(theme, size)
      if (theme === 'default' && size !== 180) await writeFile(file + '.svg', svg)
      await page.setViewportSize({ width: size, height: size })
      await page.setContent(`<style>body{margin:0}</style>${svg}`)
      await page.screenshot({ path: file + '.png', omitBackground: true })
    }
  }
} finally {
  await browser.close()
}

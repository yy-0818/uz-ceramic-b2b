import { visibleTileFraction } from './catalogCaption'
// Borderless sheets with ambiguous joins. Key by immutable asset, since a model
// can have several sheets with different formats, or a replacement photograph.
const wood = { columns: 2, rows: 2, width: 1600, height: 866, bottom: 814, sideways: false }
const woodTallCaption = { ...wood, height: 1051, bottom: 810 }
const sheets = new Map([
  ['a309ad102cad2af46d03796d3998454cb4a90c84479aacf9dfa9f008ac3335bb', woodTallCaption], // W12J577
  ['b1082a14f96798aa52b7dfb0561e8033f68109216b29d04899b4bcee73a57ef7', wood], // B12J801
  ['615f054bab6060552e690c12627e33ec7ed5ac5ac1fe8849e6dd3be3d61c5970', wood], // B12J802
  ['08e007ec71ede6fa34d1a7ff005a5fb29f3a2099330e1aa7e0aad742a21c74ae', woodTallCaption], // W12J576
  ['b141e1f9713774be42e33a09777ebe9a775cda3dfd1a7c72b48bdce80417d2a2', woodTallCaption], // W12J577
  ['5fc0c009ec34822bf402a833a5e7c8839355095ee7309e5bfbd6a1e182b5dea7', woodTallCaption], // W12J578
  ['f76a74fa415a38a813e7e2496a44d8a8ef8074306299a3ed75254d8ac1a71291', wood], // B12J804
  ['3cbae243dae3da7a6498b6f813294fc436941576f07d22c93f8ffc54f61e91b7', wood], // B12J805
  ['d241528dda1158e0b875394cae4cc67045e08de91fb2f1c5e02894d875be370c', wood], // B12J806
  ['d7121bbfb13426bcd9020b022ecabde1f7644f0480d0dc7edf960e35feb5c883', wood], // W12J576
  ['cf34bd67d8043d168dc11f14f4e53606e24c39dfbde5200303d5f924a5969b4a', { ...wood, height: 878, bottom: 810 }], // W12J578
  // B12F453 and its separate B60F605 square sample
  [
    'd05fc32c8524612557e47283786de51c94e428e6efef9006efc92dcfa7fee92e',
    { columns: 4, rows: 1, width: 1600, height: 907, bottom: 788, sideways: true },
  ],
  [
    'de704b9c31025edb96e0c529602ffcb93eebda568477a1f78d7a05079e41d859',
    { columns: 4, rows: 2, width: 1600, height: 848, bottom: 788, sideways: false },
  ],
])

export function catalogSheet(url: string) {
  const id = url?.match(/\/assets\/v1\/([a-f0-9]{64})\//)?.[1]
  return id ? sheets.get(id) : undefined
}

// First face in stored coordinates, with a small inset for compressed rules.
export function sampleRegion(url: string) {
  const sheet = catalogSheet(url)
  if (!sheet) return
  const { width, height, bottom, columns, rows, sideways } = sheet
  const w = width / columns - 12
  const h = bottom / rows - 12
  return sideways
    ? { x: (height - bottom + 6) / height, y: 6 / width, w: h / height, h: w / width, aspect: h / w }
    : { x: 6 / width, y: 6 / height, w: w / width, h: h / height, aspect: w / h }
}

// Clip only the surrounding sheet. Fit the whole selected face inside the
// available frame, swapping the frame axes in portrait layouts.
export function sampleStyle(url: string) {
  const region = sampleRegion(url)
  if (!region) return
  return fitRegion(region, true)
}

export function fitCatalogImage(image: HTMLImageElement, showcase = false) {
  if (catalogSheet(image.src)) return 1
  const h = visibleTileFraction(image)
  const aspect = image.naturalWidth / image.naturalHeight / h
  const { '--cover-width': coverWidth, ...style } = fitRegion({ x: 0, y: 0, w: 1, h, aspect }, false)
  image.style.setProperty('--cover-width', coverWidth)
  // A single uncropped photo should keep the zoom target's full rectangle
  // while decoding. Preserve orientation, sheet cropping and thumbnail cover.
  if (showcase && h === 1) {
    const axis = aspect > 1.05 ? 'face' : aspect < 1 / 1.05 ? 'portrait' : ''
    Object.assign(image.style, style, {
      width: axis ? `var(--${axis}-width, 100cqw)` : '100cqw',
      height: axis ? `var(--${axis}-height, 100cqh)` : '100cqh',
      objectFit: 'contain',
      objectPosition: 'center',
    })
  } else Object.assign(image.style, style)
  return h
}

function fitRegion(region: NonNullable<ReturnType<typeof sampleRegion>>, sheet: boolean) {
  const { x, y, w, h, aspect } = region
  const landscape = aspect > 1.05
  const portrait = aspect < 1 / 1.05
  const frameWidth = landscape ? 'var(--face-width, 100cqw)' : portrait ? 'var(--portrait-width, 100cqw)' : '100cqw'
  const frameHeight = landscape ? 'var(--face-height, 100cqh)' : portrait ? 'var(--portrait-height, 100cqh)' : '100cqh'
  const angle = landscape ? 'var(--face-angle, 0deg)' : portrait ? 'var(--portrait-angle, 0deg)' : '0deg'
  // Only thumbnails use cover. The full-size viewer keeps the entire face.
  const axes = `${frameWidth}, calc(${frameHeight} * ${aspect})`
  const faceWidth = `var(--thumbnail-width, min(${axes}))`
  return {
    '--cover-width': `max(${axes})`,
    width: `calc(${faceWidth} / ${w})`,
    height: `calc(${faceWidth} / ${aspect * h})`,
    clipPath: `inset(${100 * y}% ${100 * (1 - x - w)}% ${100 * (1 - y - h)}% ${100 * x}%)`,
    maxWidth: 'none',
    objectFit: sheet ? ('fill' as const) : ('cover' as const),
    objectViewBox: 'none',
    left: '50%',
    top: '50%',
    position: 'absolute' as const,
    transformOrigin: '0 0',
    transform: `rotate(${angle}) translate(${-100 * (x + w / 2)}%, ${-100 * (y + h / 2)}%)`,
  }
}

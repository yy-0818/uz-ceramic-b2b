import { translate as msgText } from '@/lib/i18n'
/** Immutable, shared product image sets. image_url stores the detail URL. */
export const IMAGE_VARIANTS = ['list', 'detail', 'zoom'] as const
export type ImageVariant = (typeof IMAGE_VARIANTS)[number]
export type ProductImageFiles = Record<ImageVariant, File>
export const IMAGE_EDGES: Record<ImageVariant, number> = { list: 640, detail: 1600, zoom: 2560 }
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export function visibleTileFraction(aspect: number) {
  if ((aspect >= 0.9 && aspect <= 1.1) || (aspect >= 1.36 && aspect < 1.5)) return 0.9
  if (aspect >= 1.7 && aspect < 2) return 0.85
  if ((aspect >= 1.5 && aspect < 1.6) || aspect > 4.3) return 0.74
  return aspect >= 2.4 ? 0.78 : 0.81
}

export function productImageUrl(url: string | null | undefined, variant: ImageVariant): string | null {
  if (!url) return null
  return url.replace(/(\/assets\/v1\/[a-f0-9]{64}\/)(?:list|detail|zoom)\.webp(?=[?#]|$)/, `$1${variant}.webp`)
}

/** Primary image first, stable ordering, no duplicate requests for shared assets. */
export function productImageGallery(url: string | null | undefined, urls?: string[] | null): string[] {
  return [...new Set([url, ...(urls ?? [])].filter((value): value is string => !!value))]
}

export async function sha256(data: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

export async function productImageAssetId(files: ProductImageFiles): Promise<string> {
  const hashes = await Promise.all(IMAGE_VARIANTS.map(async (key) => sha256(await files[key].arrayBuffer())))
  return sha256(new TextEncoder().encode(hashes.join('')).buffer)
}

export function normalizeProductModel(model: string): string {
  return model.normalize('NFKC').trim().toUpperCase()
}

export function modelCandidates(filename: string): string[] {
  const stem = normalizeProductModel(
    filename
      .split('/')
      .pop()
      ?.replace(/\.[^.]+$/, '') ?? '',
  )
  const codes = stem.match(/(?<![A-Z0-9])[A-Z]{1,8}\d{2,3}[A-Z]\d{3,8}[A-Z]?(?!\d)/g) ?? []
  const numeric = stem.match(/^(\d{8,})(?:\D|$)/)?.[1]
  return [...new Set([stem, ...(numeric ? [numeric] : []), ...codes])]
}

/** Keep normalization collisions visible instead of silently choosing a product. */
export function productModelIndex(models: Map<string, string>): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const [model, id] of models) {
    const key = normalizeProductModel(model)
    index.set(key, [...(index.get(key) ?? []), id])
  }
  return index
}

/** Read dimensions before allocating a decoded bitmap, including JPEGs with large ICC blocks. */
export async function productImageDimensions(file: File): Promise<[number, number]> {
  const header = new DataView(await file.slice(0, 32).arrayBuffer())
  if (header.byteLength < 10) throw new Error(msgText('clientErrors.incomplete'))
  if (header.getUint16(0) === 0xffd8) {
    let offset = 2
    for (let segments = 0; segments < 4096 && offset + 9 <= file.size; segments++) {
      const data = new DataView(await file.slice(offset, offset + 10).arrayBuffer())
      if (data.getUint8(0) !== 0xff) break
      const marker = data.getUint8(1)
      if (marker === 0xff) {
        offset++
        continue
      }
      if (marker === 0xda || marker === 0xd9) break
      if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        offset += 2
        continue
      }
      const length = data.getUint16(2)
      if (length < 2) break
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return [data.getUint16(7), data.getUint16(5)]
      }
      offset += length + 2
    }
  } else if (header.byteLength >= 24 && header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a) {
    return [header.getUint32(16), header.getUint32(20)]
  } else if (header.getUint32(0) === 0x47494638) {
    return [header.getUint16(6, true), header.getUint16(8, true)]
  } else if (header.byteLength >= 30 && header.getUint32(0) === 0x52494646 && header.getUint32(8) === 0x57454250) {
    const kind = header.getUint32(12)
    if (kind === 0x56503858) {
      const uint24 = (at: number) =>
        header.getUint8(at) + (header.getUint8(at + 1) << 8) + (header.getUint8(at + 2) << 16)
      return [uint24(24) + 1, uint24(27) + 1]
    }
    if (kind === 0x5650384c && header.getUint8(20) === 0x2f) {
      const bits = header.getUint32(21, true)
      return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]
    }
    if (kind === 0x56503820 && header.getUint8(23) === 0x9d && header.getUint16(24) === 0x012a) {
      return [header.getUint16(26, true) & 0x3fff, header.getUint16(28, true) & 0x3fff]
    }
  }
  throw new Error(msgText('clientErrors.dimensions'))
}

export async function createProductImageFiles(file: File): Promise<ProductImageFiles> {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error(msgText('clientErrors.extensions'))
  }
  if (file.size > 20 * 1024 * 1024) throw new Error(msgText('clientErrors.large'))
  const [width, height] = await productImageDimensions(file)
  if (!width || !height || width * height > 80_000_000) throw new Error(msgText('clientErrors.pixels'))
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image', colorSpaceConversion: 'default' })
  try {
    if (bitmap.width * bitmap.height > 80_000_000) throw new Error(msgText('clientErrors.pixels'))
    const files = {} as ProductImageFiles
    for (const key of IMAGE_VARIANTS) {
      const scale = Math.min(1, IMAGE_EDGES[key] / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const context = canvas.getContext('2d', { colorSpace: 'srgb' })
      if (!context) throw new Error(msgText('clientErrors.browser'))
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (value) => (value ? resolve(value) : reject(new Error(msgText('clientErrors.convert')))),
          'image/webp',
          0.9,
        )
      })
      if (blob.type !== 'image/webp' || blob.size > MAX_IMAGE_BYTES) throw new Error(msgText('clientErrors.preview'))
      files[key] = new File([blob], `${key}.webp`, { type: 'image/webp' })
      canvas.width = canvas.height = 1
    }
    return files
  } finally {
    bitmap.close()
  }
}

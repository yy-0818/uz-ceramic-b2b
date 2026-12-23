// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadLocale, setLocale } from '@/lib/i18n'
beforeEach(async () => {
  await loadLocale('zh')
  setLocale('zh')
})
import JSZip from 'jszip'
import {
  prepareProductImageImport,
  resolveImageImport,
  uploadPreparedProductImages,
} from '@/composables/useBulkProductImages'
import {
  modelCandidates,
  productImageAssetId,
  productImageUrl,
  productImageDimensions,
  sha256,
  type ProductImageFiles,
} from '@/lib/productImages'

const api = vi.hoisted(() => ({ upload: vi.fn(), attach: vi.fn(), gallery: vi.fn(), single: vi.fn() }))
vi.mock('@/composables/useProductImage', () => ({
  uploadProductImageSet: api.upload,
  attachProductImage: api.attach,
  attachProductGallery: api.gallery,
  uploadProductImage: api.single,
}))
const models = new Map([
  ['A12F004', 'p1'],
  ['Y12F902', 'p2'],
  ['010400001369', 'p3'],
])
const webp = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAdQ5jKXuf+BiOh/AAA=', 'base64')
async function bundle(source = 'A12F004-1#-纹理.jpg', alter?: (manifest: any, zip: JSZip) => void) {
  const files = Object.fromEntries(
    ['list', 'detail', 'zoom'].map((key) => [key, new File([webp], `${key}.webp`, { type: 'image/webp' })]),
  ) as ProductImageFiles
  const id = await productImageAssetId(files)
  const variants: Record<string, unknown> = {}
  const zip = new JSZip()
  for (const key of ['list', 'detail', 'zoom']) {
    const path = `assets/v1/${id}/${key}.webp`
    zip.file(path, webp)
    variants[key] = {
      path,
      sha256: await sha256(await files[key as keyof ProductImageFiles].arrayBuffer()),
      bytes: webp.length,
    }
  }
  const manifest = { version: 1, assets: [{ id, variants, sources: [{ path: source }] }] }
  alter?.(manifest, zip)
  zip.file('product-images.json', JSON.stringify(manifest))
  return new File([await zip.generateAsync({ type: 'uint8array' })], 'products.zip')
}
async function legacy(names: string[]) {
  const zip = new JSZip()
  for (const name of names) zip.file(name, webp)
  return new File([await zip.generateAsync({ type: 'uint8array' })], 'legacy.zip')
}

beforeEach(() => {
  vi.clearAllMocks()
  api.upload.mockResolvedValue('detail-url')
  api.attach.mockResolvedValue(undefined)
})

describe('product image matching and preview', () => {
  it('checks bitmap dimensions from headers before allocating a print-sized image', async () => {
    expect(await productImageDimensions(new File([webp], 'image.webp'))).toEqual([2, 2])
    const png = new Uint8Array(32)
    const view = new DataView(png.buffer)
    view.setUint32(0, 0x89504e47)
    view.setUint32(4, 0x0d0a1a0a)
    view.setUint32(16, 60000)
    view.setUint32(20, 20000)
    expect(await productImageDimensions(new File([png], 'huge.png'))).toEqual([60000, 20000])
    // JPEG SOF after a large metadata segment; do not decode or assume a 64 KB header.
    const jpeg = new Uint8Array(65560)
    const j = new DataView(jpeg.buffer)
    j.setUint16(0, 0xffd8)
    j.setUint16(2, 0xffe2)
    j.setUint16(4, 65530)
    j.setUint16(65534, 0xffc0)
    j.setUint16(65536, 17)
    j.setUint8(65538, 8)
    j.setUint16(65539, 10000)
    j.setUint16(65541, 50000)
    expect(await productImageDimensions(new File([jpeg], 'huge.jpg'))).toEqual([50000, 10000])
  })
  it('extracts factory aliases and preserves numeric leading zeros', () => {
    expect(modelCandidates('目录/A12F007=Y12F902=L12F1411-1#.jpg')).toEqual(
      expect.arrayContaining(['A12F007', 'Y12F902', 'L12F1411']),
    )
    expect(modelCandidates('010400001369.jpg')).toEqual(['010400001369'])
  })
  it('previews a real WebP bundle without any storage or database writes', async () => {
    const plan = await prepareProductImageImport(await bundle(), models)
    expect(plan.prepared).toBe(true)
    expect(plan.rows[0]).toMatchObject({ models: 'A12F004', include: true })
    expect(plan.rows[0].files?.zoom.type).toBe('image/webp')
    expect(api.upload).not.toHaveBeenCalled()
    expect(api.attach).not.toHaveBeenCalled()
  })
  it('rejects corrupted and incomplete image sets before upload', async () => {
    const damaged = await bundle(undefined, (manifest, zip) =>
      zip.file(manifest.assets[0].variants.zoom.path, Buffer.alloc(webp.length)),
    )
    await expect(prepareProductImageImport(damaged, models)).rejects.toThrow('校验失败')
    const missing = await bundle(undefined, (manifest, zip) => zip.remove(manifest.assets[0].variants.zoom.path))
    await expect(prepareProductImageImport(missing, models)).rejects.toThrow('缺失')
    expect(api.upload).not.toHaveBeenCalled()
  })
  it('rejects forged content identities and variant paths', async () => {
    const forged = await bundle(undefined, (manifest) => {
      manifest.assets[0].variants.list.path = '../../original.jpg'
    })
    await expect(prepareProductImageImport(forged, models)).rejects.toThrow('路径')
  })
  it('selects multiple candidates and links them together after all uploads complete', async () => {
    const plan = await prepareProductImageImport(await bundle(), models)
    const first = plan.rows[0]
    const rows = [first, { ...first, key: 'second', filename: 'second.webp' }]
    expect(resolveImageImport(rows, models).errors.size).toBe(0)
    api.upload.mockResolvedValueOnce('first-url').mockResolvedValueOnce('second-url')
    expect((await uploadPreparedProductImages(rows, models, new Set(), false)).ok).toBe(2)
    expect(api.gallery).toHaveBeenCalledWith('p1', ['first-url', 'second-url'])
    expect(api.attach).not.toHaveBeenCalled()
  })
  it('includes cross-package candidates in the confirmed batch', async () => {
    const file = await bundle(undefined, (manifest) => {
      manifest.assets[0].conflicting_models = ['A12F004']
    })
    const plan = await prepareProductImageImport(file, models)
    expect(plan.rows[0]).toMatchObject({ include: true, conflicts: ['A12F004'] })
    expect((await uploadPreparedProductImages(plan.rows, models, new Set(), false)).ok).toBe(1)
  })
  it('directly matches filename aliases and reuses the same asset', async () => {
    const plan = await prepareProductImageImport(await bundle('A12F004=Y12F902.jpg'), models)
    expect(resolveImageImport(plan.rows, models).errors.size).toBe(0)
    const result = await uploadPreparedProductImages(plan.rows, models, new Set(), false)
    expect(result.ok).toBe(2)
    expect(api.upload).toHaveBeenCalledTimes(1)
    expect(api.attach).toHaveBeenCalledWith('p1', 'detail-url')
    expect(api.attach).toHaveBeenCalledWith('p2', 'detail-url')
  })
  it('does not publish an incomplete gallery if any slide upload fails', async () => {
    const plan = await prepareProductImageImport(await bundle(), models)
    const rows = [plan.rows[0], { ...plan.rows[0], key: 'second', filename: 'second.webp' }]
    api.upload.mockResolvedValueOnce('one').mockRejectedValueOnce(new Error('storage unavailable'))
    expect((await uploadPreparedProductImages(rows, models, new Set(), false)).error).toBe(2)
    expect(api.attach).not.toHaveBeenCalled()
    expect(api.gallery).not.toHaveBeenCalled()
  })
  it('preserves existing images by default and allows explicit replacement', async () => {
    const plan = await prepareProductImageImport(await bundle(), models)
    const skipped = await uploadPreparedProductImages(plan.rows, models, new Set(['p1']), false)
    expect(skipped.skipped).toBe(1)
    expect(api.upload).not.toHaveBeenCalled()
    const replaced = await uploadPreparedProductImages(plan.rows, models, new Set(['p1']), true)
    expect(replaced.ok).toBe(1)
  })
  it('reports partial attachment failures without undoing other products', async () => {
    const plan = await prepareProductImageImport(await bundle('A12F004=Y12F902.jpg'), models)
    plan.rows[0].confirmed = true
    api.attach.mockRejectedValueOnce(new Error('database unavailable')).mockResolvedValueOnce(undefined)
    const result = await uploadPreparedProductImages(plan.rows, models, new Set(), false)
    expect(result).toMatchObject({ ok: 1, error: 1 })
    expect(result.files.find((f) => f.status === 'error')?.productId).toBe('p1')
  })
  it('blocks Unicode normalization collisions and retains unmatched files', async () => {
    const plan = await prepareProductImageImport(await legacy(['A12F004.webp', 'UNKNOWN.webp']), models)
    const ambiguous = new Map([...models, ['ａ１２ｆ００４', 'another']])
    expect(resolveImageImport(plan.rows, ambiguous).errors.size).toBe(1)
    const result = await uploadPreparedProductImages(plan.rows, models, new Set(), false)
    expect(result.unmatched).toBe(1)
  })
  it('keeps legacy URLs and changes only the recognized immutable variant path', () => {
    const base = `https://example.com/storage/v1/object/public/product-images/assets/v1/${'a'.repeat(64)}/detail.webp?v=1`
    expect(productImageUrl(base, 'list')).toBe(base.replace('detail.webp', 'list.webp'))
    expect(productImageUrl('https://example.com/original.jpg', 'zoom')).toBe('https://example.com/original.jpg')
    expect(productImageUrl(null, 'list')).toBeNull()
  })
})

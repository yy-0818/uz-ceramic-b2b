// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadProductImageSet, removeProductImage, attachProductImage } from '@/composables/useProductImage'
import type { ProductImageFiles } from '@/lib/productImages'
const api = vi.hoisted(() => ({
  upload: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  single: vi.fn(),
  download: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: () => ({
        upload: api.upload,
        download: api.download,
        remove: api.remove,
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn/${path}` } }),
      }),
    },
    from: () => ({
      update: (value: unknown) => {
        api.update(value)
        return { eq: () => ({ select: () => ({ single: api.single }) }) }
      },
    }),
  },
}))
const files = Object.fromEntries(
  ['list', 'detail', 'zoom'].map((k) => [k, new File(['RIFF-content'], `${k}.webp`, { type: 'image/webp' })]),
) as ProductImageFiles
import { loadLocale, setLocale } from '@/lib/i18n'
beforeEach(async () => {
  await loadLocale('zh')
  setLocale('zh')
  vi.clearAllMocks()
  api.upload.mockResolvedValue({ error: null })
  api.single.mockResolvedValue({ error: null })
  api.download.mockResolvedValue({ data: new Blob(['RIFF-content']), error: null })
})

describe('immutable product image publication', () => {
  it('uploads all three variants without overwriting and publishes the detail URL', async () => {
    const url = await uploadProductImageSet(files)
    expect(api.upload).toHaveBeenCalledTimes(3)
    expect(api.upload.mock.calls.map((c) => c[0].split('/').pop())).toEqual(['list.webp', 'detail.webp', 'zoom.webp'])
    expect(api.upload.mock.calls[0][2]).toMatchObject({ upsert: false, cacheControl: '31536000' })
    expect(url).toMatch(/\/assets\/v1\/[a-f0-9]{64}\/detail.webp$/)
    expect(api.update).not.toHaveBeenCalled()
  })
  it('reuses existing objects on retry but propagates upload failures', async () => {
    api.upload.mockResolvedValueOnce({ error: { statusCode: '409', message: 'already exists' } })
    await expect(uploadProductImageSet(files)).resolves.toContain('detail.webp')
    api.upload.mockResolvedValueOnce({ error: { statusCode: '403', message: 'not authorized' } })
    await expect(uploadProductImageSet(files)).rejects.toMatchObject({ statusCode: '403' })
    expect(api.update).not.toHaveBeenCalled()
  })
  it('refuses to reuse a corrupt remote asset', async () => {
    api.upload.mockResolvedValueOnce({ error: { statusCode: '409', message: 'already exists' } })
    api.download.mockResolvedValueOnce({ data: new Blob(['different bytes']), error: null })
    await expect(uploadProductImageSet(files)).rejects.toThrow('校验失败')
  })
  it('detaches a product without deleting assets shared by other products', async () => {
    await removeProductImage('p1')
    expect(api.update).toHaveBeenCalledWith({ image_url: null, image_urls: [] })
    expect(api.remove).not.toHaveBeenCalled()
  })
  it('replacing a gallery with one image clears the previous slides', async () => {
    await attachProductImage('p1', 'new.jpg')
    expect(api.update).toHaveBeenCalledWith({ image_url: 'new.jpg', image_urls: ['new.jpg'] })
  })
  it('does not report success when a product disappeared or RLS denies the update', async () => {
    api.single.mockResolvedValue({ error: new Error('no rows') })
    await expect(attachProductImage('missing', 'url')).rejects.toThrow('no rows')
  })
})

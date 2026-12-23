import { translate as msgText } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  createProductImageFiles,
  IMAGE_VARIANTS,
  MAX_IMAGE_BYTES,
  sha256,
  productImageAssetId,
  type ProductImageFiles,
} from '@/lib/productImages'

export interface UploadProductImageOptions {
  onProgress?: (percent: number) => void
}

/** Upload all variants before publishing the detail URL. Partial uploads are retryable. */
export async function uploadProductImageSet(
  files: ProductImageFiles,
  onProgress?: (percent: number) => void,
): Promise<string> {
  for (const key of IMAGE_VARIANTS) {
    if (files[key].type !== 'image/webp' || files[key].size > MAX_IMAGE_BYTES || !files[key].size) {
      throw new Error(msgText('clientErrors.webp'))
    }
  }
  const id = await productImageAssetId(files)
  const directory = `assets/v1/${id}`
  for (const [index, key] of IMAGE_VARIANTS.entries()) {
    const { error } = await supabase.storage.from('product-images').upload(`${directory}/${key}.webp`, files[key], {
      upsert: false,
      contentType: 'image/webp',
      cacheControl: '31536000',
    })
    // Existing content-addressed objects can be reused, including after partial failures.
    if (error) {
      const status = 'statusCode' in error ? String(error.statusCode) : ''
      if (status !== '409' && !(status === '400' && /already exists|duplicate/i.test(error.message))) throw error
      const { data, error: readError } = await supabase.storage
        .from('product-images')
        .download(`${directory}/${key}.webp`)
      if (readError) throw readError
      if (!data || (await sha256(await data.arrayBuffer())) !== (await sha256(await files[key].arrayBuffer()))) {
        throw new Error(msgText('clientErrors.verify'))
      }
    }
    onProgress?.(Math.round(((index + 1) / IMAGE_VARIANTS.length) * 90))
  }
  return supabase.storage.from('product-images').getPublicUrl(`${directory}/detail.webp`).data.publicUrl
}

export async function attachProductImage(productId: string, url: string | null): Promise<void> {
  return attachProductGallery(productId, url ? [url] : [])
}

export async function attachProductGallery(productId: string, urls: string[]): Promise<void> {
  const unique = [...new Set(urls)]
  const { error } = await (supabase as SupabaseClient)
    .from('products')
    .update({ image_url: unique[0] ?? null, image_urls: unique })
    .eq('id', productId)
    .select('id')
    .single()
  if (error) throw error
}

export async function uploadProductImage(
  productId: string,
  file: File,
  options: UploadProductImageOptions = {},
): Promise<string> {
  options.onProgress?.(0)
  const files = await createProductImageFiles(file)
  const url = await uploadProductImageSet(files, options.onProgress)
  await attachProductImage(productId, url)
  options.onProgress?.(100)
  return url
}

export async function removeProductImage(productId: string): Promise<void> {
  // Shared assets must survive detaching one product. Cleanup requires a reference audit.
  await attachProductImage(productId, null)
}

export function fmtFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function fmtFileType(mime: string): string {
  return mime.replace('image/', '').toUpperCase()
}

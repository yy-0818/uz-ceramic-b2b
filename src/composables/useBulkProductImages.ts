import { translate as msgText } from '@/lib/i18n'
import type { JSZipObject } from 'jszip'
import { catalogImageMatches } from '@/lib/productImageMatching.mjs'
import { attachProductImage, attachProductGallery, uploadProductImageSet } from './useProductImage'
import {
  createProductImageFiles,
  IMAGE_VARIANTS,
  MAX_IMAGE_BYTES,
  modelCandidates,
  normalizeProductModel,
  productImageAssetId,
  productImageDimensions,
  IMAGE_EDGES,
  productModelIndex,
  sha256,
  type ProductImageFiles,
} from '@/lib/productImages'

const MAX_TOTAL_BYTES = 200 * 1024 * 1024
const ALLOWED = new Map([
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
])

export interface ImageImportRow {
  key: string
  filename: string
  suggestedModels: string[]
  models: string
  include: boolean
  multiple: boolean
  confirmed: boolean
  conflicts?: string[]
  sourcePaths?: string[]
  files?: ProductImageFiles
  original?: File
}
export interface PreparedImageImport {
  rows: ImageImportRow[]
  prepared: boolean
}
export type BulkPhase = 'idle' | 'parsing' | 'matching' | 'uploading' | 'done'
export interface BulkProgress {
  phase: BulkPhase
  total: number
  done: number
  inFlight: string[]
  error: string | null
}
export interface BulkFileResult {
  filename: string
  model: string | null
  productId: string | null
  status: 'ok' | 'skipped' | 'unmatched' | 'error'
  message?: string
}
export interface BulkResult {
  total: number
  ok: number
  unmatched: number
  error: number
  skipped: number
  files: BulkFileResult[]
}

function entrySize(entry: JSZipObject): number {
  // JSZip exposes decompressed size in its compressed-object metadata.
  return (entry as unknown as { _data: { uncompressedSize: number } })._data.uncompressedSize
}

function suggest(rows: ImageImportRow[], models: Map<string, string>) {
  const index = productModelIndex(models)
  const names = new Map([...models].map(([name, id]) => [id, name]))
  for (const row of rows) {
    const matches = catalogImageMatches(
      row.sourcePaths ?? [row.filename],
      [...models].map(([model, id]) => ({ model, id })),
    )
    const ids = [
      ...new Set([
        ...matches.map((m) => m.productId),
        ...row.suggestedModels.flatMap((name) => index.get(normalizeProductModel(name)) ?? []),
      ]),
    ]
    row.models = ids.map((id) => names.get(id)!).join(', ')
    row.multiple = ids.length > 1
    row.confirmed = true
    row.include = ids.length > 0
  }
}

/** Validate and preview locally. This function never writes to storage or the database. */
export async function prepareProductImageImport(file: File, models: Map<string, string>): Promise<PreparedImageImport> {
  if (file.size > MAX_TOTAL_BYTES) throw new Error(msgText('clientErrors.zip'))
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const entries = Object.values(zip.files).filter((e) => !e.dir)
  if (
    entries.length > 650 ||
    entries.some((e) => !Number.isFinite(entrySize(e))) ||
    entries.reduce((sum, e) => sum + entrySize(e), 0) > MAX_TOTAL_BYTES
  ) {
    throw new Error(msgText('clientErrors.unzip'))
  }
  const manifestEntry = zip.file('product-images.json')
  const rows: ImageImportRow[] = []
  if (manifestEntry) {
    if (entrySize(manifestEntry) > 2 * 1024 * 1024) throw new Error(msgText('clientErrors.manifest'))
    const manifest = JSON.parse(await manifestEntry.async('string'))
    if (
      manifest.version !== 1 ||
      !Array.isArray(manifest.assets) ||
      !manifest.assets.length ||
      manifest.assets.length > 200
    ) {
      throw new Error(msgText('clientErrors.regenerate'))
    }
    const seen = new Set<string>()
    for (const asset of manifest.assets) {
      if (
        typeof asset.id !== 'string' ||
        !/^[a-f0-9]{64}$/.test(asset.id) ||
        seen.has(asset.id) ||
        !Array.isArray(asset.sources) ||
        !asset.sources.length ||
        asset.sources.length > 5000 ||
        asset.sources.some((s: { path?: unknown }) => typeof s?.path !== 'string')
      )
        throw new Error(msgText('clientErrors.duplicate'))
      seen.add(asset.id)
      const files = {} as ProductImageFiles
      for (const key of IMAGE_VARIANTS) {
        const metadata = asset.variants?.[key]
        const expected = `assets/v1/${asset.id}/${key}.webp`
        if (metadata?.path !== expected || !/^[a-f0-9]{64}$/.test(metadata?.sha256))
          throw new Error(msgText('clientErrors.path'))
        const entry = zip.file(expected)
        if (!entry || entrySize(entry) > MAX_IMAGE_BYTES || entrySize(entry) !== metadata.bytes)
          throw new Error(msgText('clientErrors.missing'))
        const bytes = await entry.async('arraybuffer')
        const signature = new TextDecoder('ascii').decode(bytes.slice(0, 12))
        if (
          !signature.startsWith('RIFF') ||
          signature.slice(8) !== 'WEBP' ||
          (await sha256(bytes)) !== metadata.sha256
        ) {
          throw new Error(`${msgText('clientErrors.checksum')}: ${key}`)
        }
        files[key] = new File([bytes], `${key}.webp`, { type: 'image/webp' })
        const [width, height] = await productImageDimensions(files[key])
        if (!width || !height || Math.max(width, height) > IMAGE_EDGES[key]) {
          throw new Error(`${msgText('clientErrors.oversize')}: ${key}`)
        }
      }
      if ((await productImageAssetId(files)) !== asset.id) throw new Error(msgText('clientErrors.hash'))
      const sources = asset.sources as { path: string }[]
      rows.push({
        key: asset.id,
        conflicts: Array.isArray(asset.conflicting_models)
          ? asset.conflicting_models.filter((v: unknown) => typeof v === 'string')
          : [],
        filename: sources.map((s) => s.path).join(' / '),
        sourcePaths: sources.map((s) => s.path),
        suggestedModels: [...new Set(sources.flatMap((s) => modelCandidates(s.path)))],
        models: '',
        include: false,
        multiple: false,
        confirmed: false,
        files,
      })
    }
  } else {
    const images = entries.filter(
      (e) =>
        !e.name.includes('__MACOSX/') &&
        !e.name.split('/').pop()?.startsWith('._') &&
        ALLOWED.has(e.name.split('.').pop()?.toLowerCase() ?? ''),
    )
    if (!images.length || images.length > 200) throw new Error(msgText('clientErrors.batch'))
    for (const entry of images) {
      if (entrySize(entry) > 20 * 1024 * 1024) throw new Error(msgText('clientErrors.original'))
      const type = ALLOWED.get(entry.name.split('.').pop()!.toLowerCase())!
      rows.push({
        key: entry.name,
        filename: entry.name,
        suggestedModels: modelCandidates(entry.name),
        models: '',
        include: false,
        multiple: false,
        confirmed: true,
        original: new File([await entry.async('arraybuffer')], entry.name.split('/').pop()!, { type }),
      })
    }
  }
  suggest(rows, models)
  return { rows, prepared: !!manifestEntry }
}

export function resolveImageImport(rows: ImageImportRow[], models: Map<string, string>) {
  const index = productModelIndex(models)
  const errors = new Map<string, string>()
  const selections = new Map<string, string[]>()
  for (const row of rows) {
    if (!row.include) continue
    const names = [
      ...new Set(
        row.models
          .split(/[,，;；\n]+/)
          .map(normalizeProductModel)
          .filter(Boolean),
      ),
    ]
    if (!names.length) {
      errors.set(row.key, msgText('clientErrors.model'))
      continue
    }
    const ids: string[] = []
    for (const name of names) {
      const matches = index.get(name) ?? []
      if (matches.length !== 1) errors.set(row.key, `${msgText('clientErrors.ambiguous')}: ${name}`)
      else ids.push(matches[0])
    }
    if (ids.length > 1 && !row.confirmed) errors.set(row.key, msgText('clientErrors.confirm'))
    selections.set(row.key, ids)
  }
  return { errors, selections }
}

export async function uploadPreparedProductImages(
  rows: ImageImportRow[],
  models: Map<string, string>,
  existingImages: Set<string>,
  replace: boolean,
  onProgress?: (progress: BulkProgress) => void,
): Promise<BulkResult> {
  const { errors, selections } = resolveImageImport(rows, models)
  if (errors.size) throw new Error(msgText('clientErrors.conflicts'))
  const results: BulkFileResult[] = []
  const names = new Map([...models].map(([name, id]) => [id, name]))
  const selected = rows.filter((r) => r.include)
  let done = 0
  const pending = new Set<string>()
  const emit = (phase: BulkPhase) =>
    onProgress?.({ phase, total: selected.length, done, inFlight: [...pending], error: null })
  for (const row of rows.filter((r) => !r.include)) {
    results.push({
      filename: row.filename,
      model: null,
      productId: null,
      status: row.models ? 'skipped' : 'unmatched',
      message: row.models ? msgText('clientErrors.skip') : msgText('clientErrors.pending'),
    })
  }
  // Upload each selected asset once, then atomically attach every slide for a product.
  // This avoids workers racing to overwrite a gallery and keeps partial sets unpublished.
  const uploaded = new Map<string, string>()
  const uploadErrors = new Map<string, string>()
  let cursor = 0
  await Promise.all(
    Array.from({ length: Math.min(3, selected.length) }, async () => {
      while (cursor < selected.length) {
        const row = selected[cursor++]
        const targets = selections.get(row.key)!.filter((id) => replace || !existingImages.has(id))
        if (!targets.length) {
          done++
          continue
        }
        pending.add(row.filename)
        emit('uploading')
        try {
          uploaded.set(
            row.key,
            await uploadProductImageSet(row.files ?? (await createProductImageFiles(row.original!))),
          )
        } catch (error) {
          uploadErrors.set(row.key, error instanceof Error ? error.message : String(error))
        } finally {
          done++
          pending.delete(row.filename)
          emit('uploading')
        }
      }
    }),
  )
  const groups = new Map<string, ImageImportRow[]>()
  for (const row of selected)
    for (const id of selections.get(row.key)!) {
      groups.set(id, [...(groups.get(id) ?? []), row])
    }
  for (const [id, gallery] of groups) {
    if (!replace && existingImages.has(id)) {
      for (const row of gallery)
        results.push({
          filename: row.filename,
          model: names.get(id)!,
          productId: id,
          status: 'skipped',
          message: msgText('clientErrors.keep'),
        })
      continue
    }
    try {
      const failed = gallery.find((row) => uploadErrors.has(row.key))
      if (failed) throw new Error(uploadErrors.get(failed.key))
      const urls = [...new Set(gallery.map((row) => uploaded.get(row.key)!))]
      if (urls.length === 1) await attachProductImage(id, urls[0])
      else await attachProductGallery(id, urls)
      for (const row of gallery)
        results.push({
          filename: row.filename,
          model: names.get(id)!,
          productId: id,
          status: 'ok',
          message: uploaded.get(row.key),
        })
    } catch (error) {
      for (const row of gallery)
        results.push({
          filename: row.filename,
          model: names.get(id)!,
          productId: id,
          status: 'error',
          message: error instanceof Error ? error.message : String(error),
        })
    }
  }
  emit('done')
  return {
    total: results.length,
    ok: results.filter((r) => r.status === 'ok').length,
    unmatched: results.filter((r) => r.status === 'unmatched').length,
    error: results.filter((r) => r.status === 'error').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    files: results,
  }
}

#!/usr/bin/env node
/** Read-only plan by default; --apply uploads immutable assets and links unambiguous, empty product images. */
import { loadEnvFile } from 'node:process'
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { planProductImageLinks } from '../src/lib/productImageMatching.mjs'
const PROJECT = 'olnawzjgfrbduzfithjj'
const VARIANTS = ['list', 'detail', 'zoom']
const hash = (data) => createHash('sha256').update(data).digest('hex')
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
async function save(path, value) {
  await writeFile(path + '.tmp', JSON.stringify(value, null, 2))
  await rename(path + '.tmp', path)
}
export async function inspectManifest(root) {
  const manifest = JSON.parse(await readFile(resolve(root, 'product-images.json'), 'utf8'))
  if (manifest.version !== 1 || !Array.isArray(manifest.assets)) throw new Error('Unsupported manifest')
  const tasks = [],
    ids = new Set()
  for (const asset of manifest.assets) {
    if (!/^[a-f0-9]{64}$/.test(asset.id) || ids.has(asset.id) || !Array.isArray(asset.sources))
      throw new Error('Invalid asset')
    ids.add(asset.id)
    const hashes = []
    for (const variant of VARIANTS) {
      const metadata = asset.variants[variant]
      const path = `assets/v1/${asset.id}/${variant}.webp`
      if (metadata.path !== path || !/^[a-f0-9]{64}$/.test(metadata.sha256)) throw new Error('Invalid asset path')
      const bytes = await readFile(resolve(root, path))
      if (
        !bytes.length ||
        bytes.length > 5 * 1024 * 1024 ||
        bytes.length !== metadata.bytes ||
        hash(bytes) !== metadata.sha256 ||
        bytes.toString('ascii', 0, 4) !== 'RIFF' ||
        bytes.toString('ascii', 8, 12) !== 'WEBP'
      )
        throw new Error('Corrupt asset: ' + path)
      hashes.push(metadata.sha256)
      tasks.push({ path, sha256: metadata.sha256, bytes: metadata.bytes })
    }
    if (hash(hashes.join('')) !== asset.id) throw new Error('Invalid content identity')
  }
  return { manifest, tasks }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.some((x) => !['--apply', '--verify', '--gallery'].includes(x)))
    throw new Error('Use --apply, --verify, and/or --gallery')
  try {
    loadEnvFile('.env')
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const origin = process.env.B2B_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const key = process.env.B2B_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY
  if (!key || origin !== `https://${PROJECT}.supabase.co`) throw new Error('Production target or credential mismatch')
  if ((await readFile('supabase/.temp/project-ref', 'utf8')).trim() !== PROJECT)
    throw new Error('Linked project mismatch')
  const root = resolve('docs/product-images')
  await mkdir(root, { recursive: true })
  async function request(path, options = {}) {
    const r = await fetch(origin + path, {
      ...options,
      headers: { apikey: key, Authorization: `Bearer ${key}`, ...options.headers },
      signal: AbortSignal.timeout(120000),
    })
    if (!r.ok) {
      const body = await r.json().catch(() => ({}))
      const error = new Error(
        `Remote ${options.method ?? 'GET'} failed (${r.status}): ${body.message ?? body.error ?? 'request rejected'}`,
      )
      error.status = r.status
      error.code = body.error ?? body.code
      throw error
    }
    return r
  }
  const products = []
  let cursor = '00000000-0000-0000-0000-000000000000'
  while (true) {
    const r = await request(
      `/rest/v1/products?select=id,model,image_url,image_urls,updated_at&order=id&limit=500&id=gt.${cursor}`,
    )
    const page = await r.json()
    if (!page.length) break
    products.push(...page)
    cursor = page.at(-1).id
  }
  const bucket = await (await request('/storage/v1/bucket/product-images')).json()
  if (
    !bucket.public ||
    (bucket.allowed_mime_types &&
      !bucket.allowed_mime_types.includes('image/webp') &&
      !bucket.allowed_mime_types.includes('image/*'))
  ) {
    throw new Error('Product bucket does not permit public WebP display')
  }
  const { manifest, tasks } = await inspectManifest(root)
  const links = planProductImageLinks(manifest.assets, products, { expandGallery: args.includes('--gallery') })
  const stats = links.reduce((counts, row) => ({ ...counts, [row.status]: (counts[row.status] ?? 0) + 1 }), {})
  const plan = {
    project: PROJECT,
    created_at: new Date().toISOString(),
    assets: manifest.assets.length,
    objects: tasks.length,
    bytes: tasks.reduce((sum, t) => sum + t.bytes, 0),
    stats,
    links,
  }
  await save(resolve(root, 'production-plan.json'), plan)
  await save(resolve(root, 'production-products.json'), products)
  console.log(
    JSON.stringify({
      stage: 'plan',
      project: PROJECT,
      assets: plan.assets,
      objects: plan.objects,
      bytes: plan.bytes,
      stats,
    }),
  )
  if (!args.includes('--apply') && !args.includes('--verify')) return
  const statePath = resolve(root, 'production-upload-state.json')
  let state
  try {
    state = JSON.parse(await readFile(statePath, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  state ??= { project: PROJECT, objects: {}, links: {}, created_at: new Date().toISOString() }
  if (state.project !== PROJECT) throw new Error('Checkpoint project mismatch')
  let saveQueue = Promise.resolve()
  function checkpoint() {
    saveQueue = saveQueue.then(() => save(statePath, state))
    return saveQueue
  }
  let completed = 0,
    uploaded = 0,
    reused = 0,
    verified = 0
  const failures = []
  let cursorTask = 0
  const verifyOnly = !args.includes('--apply')
  async function verifyObject(task) {
    const r = await request('/storage/v1/object/authenticated/product-images/' + task.path)
    const bytes = Buffer.from(await r.arrayBuffer())
    if (bytes.length !== task.bytes || hash(bytes) !== task.sha256)
      throw new Error('Remote content mismatch: ' + task.path)
  }
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (cursorTask < tasks.length) {
        const task = tasks[cursorTask++]
        try {
          if (verifyOnly) {
            await verifyObject(task)
            verified++
          } else if (state.objects[task.path]?.sha256 === task.sha256) reused++
          else {
            const bytes = await readFile(resolve(root, task.path))
            for (let attempt = 0; ; attempt++) {
              try {
                await request('/storage/v1/object/product-images/' + task.path, {
                  method: 'POST',
                  headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'max-age=31536000', 'x-upsert': 'false' },
                  body: bytes,
                })
                uploaded++
                break
              } catch (e) {
                if (
                  e.status === 409 ||
                  (e.status === 400 && /duplicate|already exists|resourcealreadyexists/i.test(e.message + ' ' + e.code))
                ) {
                  await verifyObject(task)
                  reused++
                  break
                }
                if (attempt >= 4 || (e.status && e.status < 500 && ![408, 429].includes(e.status))) throw e
                await sleep(1000 * 2 ** attempt)
              }
            }
            state.objects[task.path] = { sha256: task.sha256, bytes: task.bytes }
            await checkpoint()
          }
        } catch (e) {
          failures.push({ path: task.path, error: e.message })
        }
        completed++
        if (completed % 100 === 0 || completed === tasks.length)
          console.log(
            JSON.stringify({
              stage: verifyOnly ? 'verify' : 'upload',
              completed,
              total: tasks.length,
              uploaded,
              reused,
              verified,
              failures: failures.length,
            }),
          )
      }
    }),
  )
  await saveQueue
  await save(resolve(root, 'production-upload-errors.json'), failures)
  if (failures.length) throw new Error(`Object transfer failed for ${failures.length} files; checkpoint retained`)
  if (!verifyOnly) {
    let linkedThisRun = 0
    // Back up prior values; optimistic updates check the model, prior URL and updated_at.
    const backup = resolve(
      root,
      args.includes('--gallery') ? 'production-gallery-backup.json' : 'production-image-backup.json',
    )
    try {
      await writeFile(backup, JSON.stringify({ project: PROJECT, at: new Date().toISOString(), products }, null, 2), {
        flag: 'wx',
      })
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
    for (const link of links.filter((l) => l.status === 'ready')) {
      const paths = link.assetIds.flatMap((id) => VARIANTS.map((key) => `assets/v1/${id}/${key}.webp`))
      if (paths.some((p) => !state.objects[p])) throw new Error('Cannot link incomplete asset')
      const imageUrls = link.assetIds.map(
        (id) => origin + `/storage/v1/object/public/product-images/assets/v1/${id}/detail.webp`,
      )
      const imageUrl = imageUrls[0]
      const product = products.find((p) => p.id === link.productId)
      if (product.image_url === imageUrl && JSON.stringify(product.image_urls) === JSON.stringify(imageUrls)) {
        state.links[link.productId] = { model: link.model, image_url: imageUrl, image_urls: imageUrls }
        continue
      }
      const query = new URLSearchParams({
        id: `eq.${link.productId}`,
        model: `eq.${link.model}`,
        image_url: link.previousUrl ? `eq.${link.previousUrl}` : 'is.null',
        updated_at: `eq.${product.updated_at}`,
        select: 'id,model,image_url,image_urls',
      })
      const response = await request('/rest/v1/products?' + query, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ image_url: imageUrl, image_urls: imageUrls }),
      })
      const rows = await response.json()
      if (rows.length) {
        state.links[link.productId] = { model: link.model, image_url: imageUrl, image_urls: imageUrls }
        await checkpoint()
      } else {
        throw new Error(`Product changed during publication: ${link.model}; re-run to review the current plan`)
      }
      linkedThisRun++
      if (linkedThisRun % 100 === 0)
        console.log(
          JSON.stringify({ stage: 'link', completed: linkedThisRun, linked: Object.keys(state.links).length }),
        )
    }
    state.completed_at = new Date().toISOString()
    await checkpoint()
  }
  const summary = {
    project: PROJECT,
    at: new Date().toISOString(),
    assets: plan.assets,
    objects: tasks.length,
    uploaded,
    reused,
    verified,
    linked_products: Object.keys(state.links).length,
    matching: stats,
    failures: failures.length,
  }
  await save(resolve(root, verifyOnly ? 'production-verification.json' : 'production-publish-result.json'), summary)
  console.log(JSON.stringify({ stage: 'complete', ...summary }))
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}

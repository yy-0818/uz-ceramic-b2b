// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { inspectManifest } from '../scripts/publish-product-images.mjs'
const directories: string[] = []
afterEach(async () => {
  await Promise.all(directories.splice(0).map((p) => rm(p, { recursive: true, force: true })))
})
const bytes = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAdQ5jKXuf+BiOh/AAA=', 'base64')
const hash = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'image-publish-'))
  directories.push(root)
  const id = hash(hash(bytes).repeat(3))
  const variants: Record<string, any> = {}
  await mkdir(join(root, 'assets', 'v1', id), { recursive: true })
  for (const key of ['list', 'detail', 'zoom']) {
    const path = `assets/v1/${id}/${key}.webp`
    variants[key] = { path, bytes: bytes.length, sha256: hash(bytes) }
    await writeFile(join(root, path), bytes)
  }
  const manifest = { version: 1, assets: [{ id, variants, sources: [{ path: 'A12F004.jpg' }] }] }
  await writeFile(join(root, 'product-images.json'), JSON.stringify(manifest))
  return { root, manifest }
}
describe('production image preflight', () => {
  it('validates every asset byte before issuing any production mutation', async () => {
    const { root } = await fixture()
    const result = await inspectManifest(root)
    expect(result.manifest.assets).toHaveLength(1)
    expect(result.tasks).toHaveLength(3)
    expect(result.tasks.every((t: any) => t.sha256 === hash(bytes))).toBe(true)
  })
  it('rejects corrupt bytes and traversal paths before network activity', async () => {
    const { root, manifest } = await fixture()
    await writeFile(join(root, manifest.assets[0].variants.zoom.path), 'broken')
    await expect(inspectManifest(root)).rejects.toThrow('Corrupt asset')
    manifest.assets[0].variants.list.path = '../original.zip'
    await writeFile(join(root, 'product-images.json'), JSON.stringify(manifest))
    await expect(inspectManifest(root)).rejects.toThrow('Invalid asset path')
  })
})

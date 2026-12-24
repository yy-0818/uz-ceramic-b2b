import { expect, it, vi } from 'vitest'
import { defaults } from '../src/lib/roomPlan'

it('only resolves complete models using local or public catalog textures', async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://catalog.example')
  try {
    const { sharedShowroom } = await import('../src/lib/sharedShowroom')
    const main = {
      url: 'https://catalog.example/storage/v1/object/public/product-images/assets/v1/abc/detail.webp',
      finish: 'satin',
    }
    const plan = {
      floor: 'a',
      wall: 'b',
      space: 'facade',
      measure: defaults,
      split: { columns: 0, rows: 0 },
      light: 1,
      view: 'rear',
      main,
      accent: { url: '/showroom/oak.webp' },
    }
    const parse = (patch: object) => sharedShowroom(JSON.stringify({ ...plan, ...patch }))
    expect(parse({})).toMatchObject(plan)
    for (const url of [
      'https://untrusted.example/a.webp',
      '/showroom/../private.webp',
      main.url + '?token=private',
      main.url.replace('public', 'sign'),
      'data:image/png;base64,abc',
    ]) {
      expect(parse({ main: { url } })).toBeUndefined()
      expect(parse({ accent: { url } })).toBeUndefined()
    }
    for (const patch of [
      { accent: null },
      { light: 3 },
      { view: 'invalid' },
      { main: { ...main, size: { width: -1, height: 20 } } },
    ])
      expect(parse(patch)).toBeUndefined()
  } finally {
    vi.unstubAllEnvs()
  }
})

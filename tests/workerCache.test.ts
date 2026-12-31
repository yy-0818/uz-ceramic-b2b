import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

const source = readFileSync('public/sw.js', 'utf8')
const origin = 'https://app.test'
function worker(fetch: typeof globalThis.fetch, open: () => Promise<unknown>) {
  const handlers: Record<string, (event: unknown) => void> = {}
  const self = {
    location: { origin },
    addEventListener(name: string, handler: (event: unknown) => void) {
      handlers[name] = handler
    },
  }
  runInNewContext(source, { self, URL, Response, fetch, caches: { open }, setTimeout, clearTimeout })
  return (path: string, mode = 'cors') => {
    const writes: Promise<unknown>[] = []
    let response: Promise<Response> | undefined
    handlers.fetch({
      request: { url: origin + path, method: 'GET', mode },
      respondWith: (value: Promise<Response>) => (response = value),
      waitUntil: (promise: Promise<unknown>) => writes.push(promise),
    })
    return { response, writes }
  }
}

it('revalidates the brand mark and keeps the last usable image when offline or served the HTML shell', async () => {
  const put = vi.fn()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('new logo', { headers: { 'Content-Type': 'image/png' } }))
    .mockResolvedValueOnce(new Response('shell', { headers: { 'Content-Type': 'text/html' } }))
    .mockRejectedValueOnce(new Error('offline'))
  const request = worker(fetch, async () => ({ put, match: async () => new Response('cached logo') }))
  const path = '/icon-new-year-192.png'
  const first = request(path)
  expect(await (await first.response)?.text()).toBe('new logo')
  expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ url: origin + path }), { cache: 'no-cache' })
  await Promise.all(first.writes)
  expect(await (await request(path).response)?.text()).toBe('cached logo')
  expect(await (await request(path).response)?.text()).toBe('cached logo')
  expect(put).toHaveBeenCalledTimes(1)
})

it.each(['/assets/app.js', '/catalog?hub=find', '/manifest.webmanifest'])(
  'serves the network response before the cache finishes writing %s',
  async (path) => {
    let finish!: () => void
    const pending = new Promise<void>((resolve) => (finish = resolve))
    const put = vi.fn(() => pending)
    const request = worker(
      async () =>
        new Response('live', {
          headers: { 'Content-Type': path.startsWith('/catalog') ? 'text/html' : 'application/json' },
        }),
      async () => ({ match: async () => undefined, put }),
    )
    const { response, writes } = request(path, path.startsWith('/catalog') ? 'navigate' : 'cors')
    try {
      expect(await (await response)!.text()).toBe('live')
      await vi.waitFor(() => expect(put).toHaveBeenCalledOnce())
      expect(writes.length).toBeGreaterThan(0)
    } finally {
      finish()
    }
    await Promise.all(writes)
  },
  1200,
)

it('continues fetching scripts if cache access stalls or storage runs out', async () => {
  for (const open of [
    () => new Promise(() => {}),
    async () => {
      throw new Error('disabled')
    },
    async () => ({
      match: async () => undefined,
      put: async () => {
        throw new Error('quota')
      },
    }),
  ]) {
    const { response } = worker(async () => new Response('script'), open)('/assets/main.js')
    expect(await (await response)!.text()).toBe('script')
  }
}, 1800)

it('keeps the offline shell, avoids caching HTML as JS and ignores API traffic', async () => {
  const put = vi.fn()
  const request = worker(
    async (req) => {
      if ((req as Request).mode === 'navigate') throw Error('offline')
      return new Response('<html>', { headers: { 'Content-Type': 'text/html' } })
    },
    async () => ({ match: async (key: unknown) => (key === '/' ? new Response('offline shell') : undefined), put }),
  )
  expect(await (await request('/orders', 'navigate').response)!.text()).toBe('offline shell')
  expect((await request('/assets/old.js').response)?.status).toBe(404)
  expect(request('/rest/v1/users').response).toBeUndefined()
  expect(put).not.toHaveBeenCalled()
})

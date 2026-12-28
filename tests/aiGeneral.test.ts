// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { events } from '../supabase/functions/tileport-ai-chat/events'
import { generalNotice } from '../supabase/functions/tileport-ai-chat/answer'

type Handler = (request: Request) => Promise<Response>
let handle: Handler
beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => (name === 'SUPABASE_URL' ? 'https://db.invalid' : 'mock') },
    serve: (callback: Handler) => (handle = callback),
  })
  await import('../supabase/functions/tileport-ai-chat/index')
})
afterAll(() => vi.unstubAllGlobals())

const requestId = '11111111-1111-4111-8111-111111111111'
const question = '现代风格客厅适合浅灰色瓷砖吗？'
const reply = '浅灰色可以搭配暖木色家具。'
function ask(body = {}) {
  return handle(
    new Request('https://edge.invalid', {
      method: 'POST',
      headers: { authorization: 'Bearer mock' },
      body: JSON.stringify({ question, requestId, stream: true, answer: true, locale: 'zh', ...body }),
    }),
  )
}
function mockServices({ initial = 'general', final = 'general', reserve = 'reserved' } = {}) {
  const paths: string[] = []
  const charges: unknown[] = []
  const prompts: unknown[] = []
  let checked = false
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname
    paths.push(path)
    if (path === '/auth/v1/user') return Response.json({ id: 'staff' })
    if (path === '/rest/v1/rpc/tp_ai_session') {
      const scope = checked ? final : initial
      checked = true
      return Response.json(scope)
    }
    const body = JSON.parse(String(init.body))
    if (path === '/rest/v1/rpc/tp_ai_charge') {
      charges.push(body)
      return Response.json(charges.length === 1 ? reserve : 'settled')
    }
    if (path !== '/v1/responses') throw Error('unexpected call ' + path)
    prompts.push(body)
    const response = {
      status: 'completed',
      usage: { input_tokens: 25, output_tokens: 8 },
      output: [{ type: 'message', content: [{ type: 'output_text', text: reply }] }],
    }
    return new Response(
      [
        { type: 'response.output_text.delta', delta: reply },
        { type: 'response.completed', response },
      ]
        .map((frame) => 'data: ' + JSON.stringify(frame) + '\n\n')
        .join(''),
    )
  })
  return { paths, prompts, charges }
}
async function frames(response: Response) {
  const out = []
  for await (const frame of events(response.body!)) out.push(frame)
  return out
}

it('streams advice with one metered call and ignores forged roles, customer data and prior product context', async () => {
  const { paths, prompts, charges } = mockServices()
  const response = await ask({
    scope: 'admin',
    previous: { model: 'SECRET', design: { color: ['白'] }, customer: 'PRIVATE', balance: 123456 },
  })
  expect(await frames(response)).toEqual([
    { type: 'start' },
    { type: 'delta', delta: reply },
    {
      type: 'done',
      mode: 'ai',
      complete: true,
      prepare: false,
      accessVerified: true,
      cards: [],
      choices: [],
      language: 'zh',
      demo: false,
    },
  ])
  expect(paths).toEqual([
    '/auth/v1/user',
    '/rest/v1/rpc/tp_ai_session',
    '/rest/v1/rpc/tp_ai_charge',
    '/v1/responses',
    '/rest/v1/rpc/tp_ai_charge',
    '/rest/v1/rpc/tp_ai_session',
  ])
  expect(prompts).toMatchObject([
    { input: question, instructions: expect.stringContaining('no access to stock'), stream: true, store: false },
  ])
  expect(JSON.stringify(prompts)).not.toMatch(/SECRET|PRIVATE|123456|LIVE_INVENTORY|warehouse records/)
  expect(charges).toEqual([
    { uid_: 'staff', request_: requestId },
    { uid_: 'staff', request_: requestId, input_: 25, output_: 8 },
  ])
})

it('keeps restricted questions and non-stream requests out of inference and inventory lookup', async () => {
  const { paths } = mockServices()
  expect(generalNotice('全库有多少个型号、多少箱和多少平方米？', 'zh')).toContain('无法查询库存')
  expect(generalNotice('Contact me at me@example.invalid', 'en')).toContain('cannot check stock')
  expect(generalNotice('How do I match a tile border?', 'en')).toBeUndefined()
  expect(generalNotice('35 平方米铺 600×1200 的砖要预留多少损耗？', 'zh')).toBeUndefined()
  for (const q of [
    '全库库存多少？',
    '调出客户电话',
    '帮我下单',
    'What is in stock?',
    'Покажи остатки',
    'Omborda qancha?',
  ]) {
    expect(await (await ask({ question: q })).json()).toMatchObject({
      mode: 'staffScope',
      message: expect.stringContaining('无法查询库存'),
    })
  }
  expect(await (await ask({ question: '余额多少' })).json()).toMatchObject({ mode: 'restricted' })
  expect((await ask({ stream: false })).status).toBe(400)
  expect((await ask({ answer: false })).status).toBe(400)
  expect(new Set(paths)).toEqual(new Set(['/auth/v1/user', '/rest/v1/rpc/tp_ai_session']))
})

it('rejects unknown roles, enforces quota before inference and rechecks access on completion', async () => {
  const closed = mockServices({ initial: 'unknown' })
  expect((await ask()).status).toBe(403)
  expect(closed.charges).toEqual([])
  const limited = mockServices({ reserve: 'limit' })
  expect(await (await ask()).json()).toEqual({ mode: 'limit' })
  expect(limited.prompts).toEqual([])
  const changed = mockServices({ final: 'admin' })
  expect((await frames(await ask())).at(-1)).toEqual({ type: 'done', mode: 'denied' })
  expect(changed.charges).toHaveLength(2)
})

it('lets Safari reuse a preflight without caching AI responses or authorizing a POST', async () => {
  const { paths } = mockServices()
  const opts = await handle(new Request('https://edge.invalid', { method: 'OPTIONS' }))
  expect(opts.headers.get('Access-Control-Max-Age')).toBe('600')
  expect(opts.headers.get('Access-Control-Allow-Methods')).toContain('POST')
  expect(opts.headers.get('Access-Control-Allow-Headers')).toContain('x-region')
  const anonymous = await handle(new Request('https://edge.invalid', { method: 'POST' }))
  expect(anonymous.status).toBe(401)
  expect(anonymous.headers.get('Cache-Control')).toContain('no-store')
  expect(paths).toEqual([])
})

it('opens the stream after authorization and quota, before a slow stock read completes', async () => {
  const calls: string[] = []
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  vi.stubGlobal('fetch', async (url: string) => {
    const path = new URL(url).pathname
    calls.push(path)
    if (path === '/auth/v1/user') return Response.json({ id: 'staff' })
    if (path.endsWith('/tp_ai_session')) return Response.json('admin')
    if (path.endsWith('/tp_ai_charge')) return Response.json('reserved')
    if (path.endsWith('/tp_admin_ai_catalog')) {
      await held
      return new Response(null, { status: 403 })
    }
    throw Error('no inference on catalog failure')
  })
  const response = await ask({ question: '全库多少箱？' })
  const stream = events(response.body!)
  expect((await stream.next()).value).toEqual({ type: 'start' })
  expect(calls).toEqual([
    '/auth/v1/user',
    '/rest/v1/rpc/tp_ai_session',
    '/rest/v1/rpc/tp_ai_charge',
    '/rest/v1/rpc/tp_admin_ai_catalog',
  ])
  release()
  expect((await stream.next()).value).toEqual({ type: 'done', mode: 'offline' })
  expect((await stream.next()).done).toBe(true)
  expect(calls).toHaveLength(4)
})

import { financeQuestion, financeNotice, staffNotice } from './privacy.ts'
import { designRequest, interpret } from './design.ts'
import { events } from './events.ts'
import { generalInstructions, generalNotice, lookup, instructions, type ChatScope } from './answer.ts'
const env = (name: string) => Deno.env.get(name) ?? ''
const base = env('SUPABASE_URL')
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization,apikey,x-client-info,content-type,x-region',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
}
const send = (result: unknown, status = 200) => new Response(JSON.stringify(result), { status, headers })
const properties = {
  intent: { type: 'string', enum: ['stock', 'price', 'order', 'human', 'help', 'unknown'] },
  model: { type: 'string' },
  size: { type: 'string' },
  shade: { type: 'string' },
  grade: { type: 'integer', enum: [0, 1, 2] },
  area: { type: 'number' },
  language: { type: 'string', enum: ['zh', 'ru', 'en', 'uz'] },
}
Deno.serve(async (req) => {
  // Cache only the CORS permission, never a user session or an answer.
  if (req.method === 'OPTIONS')
    return new Response(null, {
      headers: { ...headers, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '600' },
    })
  if (req.method !== 'POST') return send({}, 405)
  const authorization = req.headers.get('authorization') ?? ''
  if (!/^Bearer \S+$/i.test(authorization)) return send({}, 401)
  const userHeaders = { authorization, apikey: env('SUPABASE_ANON_KEY'), 'Content-Type': 'application/json' }
  try {
    async function currentAccess(): Promise<ChatScope | 'general' | false> {
      const response = await fetch(base + '/rest/v1/rpc/tp_ai_session', {
        method: 'POST',
        headers: userHeaders,
        body: '{}',
        signal: AbortSignal.timeout(4000),
      })
      if (!response.ok) return false
      const role = await response.json()
      if (role === 'admin' || role === 'customer' || role === 'general') return role
      if (role === 'test') return 'test'
      return false
    }
    const [auth, access] = await Promise.all([
      fetch(base + '/auth/v1/user', { headers: userHeaders, signal: AbortSignal.timeout(5000) }),
      currentAccess(),
    ])
    if (!auth.ok) return send({}, 401)
    const { id } = await auth.json()
    if (!id || !access) return send({}, 403)
    const { question, requestId, stream, answer, locale, previous } = await req.json()
    if (
      typeof question !== 'string' ||
      !question.trim() ||
      question.length > 1000 ||
      !/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/i.test(requestId)
    )
      return send({}, 400)
    const streaming = stream === true && answer === true
    const lang = ['zh', 'ru', 'uz', 'en'].includes(locale) ? locale : 'zh'
    if (access === 'general' && !streaming) return send({}, 400)
    if (financeQuestion(question)) return send({ mode: 'restricted', message: financeNotice(question, lang) })
    if (access === 'admin' || access === 'general') {
      const message = access === 'general' ? generalNotice(question, lang) : staffNotice(question, lang)
      if (message) return send({ mode: 'staffScope', message })
    }
    const key = env('TILEPORT_OPENAI_API_KEY')
    if (!key) return send({ mode: 'offline' })
    const service = env('SUPABASE_SERVICE_ROLE_KEY')
    async function meter(extra: Record<string, number> = {}) {
      const response = await fetch(base + '/rest/v1/rpc/tp_ai_charge', {
        method: 'POST',
        headers: { apikey: service, authorization: 'Bearer ' + service, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid_: id, request_: requestId, ...extra }),
        signal: AbortSignal.timeout(5000),
      })
      if (!response.ok) throw Error('meter')
      return response.json()
    }
    const scope = access === 'test' && id !== '13674a05-5c1a-4f58-be17-727ee6afcd1d' ? 'basic' : access
    const catalogs = {
      admin: 'tp_admin_ai_catalog',
      customer: 'tp_customer_ai_catalog',
      test: 'tp_tile_catalog',
      basic: 'test_stock_catalog',
    }
    const styling = scope !== 'general' && scope !== 'basic' && streaming && designRequest(question, lang, previous)
    async function readCatalog() {
      if (scope === 'general') throw Error('denied')
      const response = await fetch(base + '/rest/v1/rpc/' + catalogs[scope], {
        method: 'POST',
        headers: userHeaders,
        body: '{}',
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) throw Error('catalog')
      return response.json()
    }
    // No expensive catalog lookup or inference after a budget or rate rejection.
    const result = await meter()
    if (result !== 'reserved') return send({ mode: result })
    async function generate(push: (delta: string) => void) {
      // The authenticated, metered stream is already open while inventory loads.
      const [parsed, records] = styling
        ? await Promise.all([interpret(question, previous, key), readCatalog()])
        : [undefined, undefined]
      const found =
        streaming && scope !== 'general'
          ? await lookup(question, lang, previous, records ? async () => records : readCatalog, parsed?.prefs, scope)
          : null
      const payload =
        scope === 'general'
          ? { instructions: generalInstructions, input: question, max_output_tokens: 650 }
          : found
            ? {
                instructions: instructions(found.demo, !!found.facts.topModel, scope),
                input: JSON.stringify({ question, ...found.facts }),
                max_output_tokens: 650,
              }
            : {
                instructions:
                  'Classify this tile shop question. Extract explicit model, size, shade, grade and area. Use empty strings or zero for missing values.',
                input: question,
                max_output_tokens: 240,
                text: {
                  format: {
                    type: 'json_schema',
                    name: 'tile_search',
                    strict: true,
                    schema: {
                      type: 'object',
                      properties,
                      required: Object.keys(properties),
                      additionalProperties: false,
                    },
                  },
                },
              }
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          model: 'gpt-6-luna',
          store: false,
          stream: streaming,
          reasoning: { effort: 'none' },
          ...payload,
        }),
      })
      if (!response.ok || !response.body) throw Error('upstream')
      let data,
        received = ''
      if (streaming) {
        for await (const event of events(response.body)) {
          if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
            received += event.delta
            push(event.delta)
          } else if (event.type === 'response.completed' || event.type === 'response.incomplete') {
            data = event.response
            break
          } else if (event.type === 'error' || event.type === 'response.failed') throw Error('generation')
        }
      } else data = await response.json()
      const usage = data?.usage
      if (!Number.isSafeInteger(usage?.input_tokens) || !Number.isSafeInteger(usage?.output_tokens))
        throw Error('usage')
      const [, allowed] = await Promise.all([
        meter({
          input_: usage.input_tokens + (parsed?.usage.input_tokens ?? 0),
          output_: usage.output_tokens + (parsed?.usage.output_tokens ?? 0),
        }),
        streaming ? currentAccess() : true,
      ])
      if (!allowed || (streaming && allowed !== access)) return { mode: 'denied' }
      if (data.status !== 'completed') throw Error('incomplete')
      const item = data.output.find((o: { type: string }) => o.type === 'message')?.content?.[0]
      if (item?.type !== 'output_text') throw Error('refused')
      if (!streaming) return { mode: 'ai', filter: JSON.parse(item.text) }
      if (!received.trim() || received !== item.text) throw Error('partial')
      return {
        mode: 'ai',
        complete: true,
        prepare: found?.prepare ?? false,
        accessVerified: true,
        cards: found?.cards ?? [],
        choices: found?.choices ?? [],
        context: found?.context,
        language: found?.language ?? lang,
        demo: found?.demo ?? false,
      }
    }
    if (!streaming) return send(await generate(() => {}))
    const encoder = new TextEncoder()
    let disconnected = false
    const body = new ReadableStream({
      start(controller) {
        const emit = (payload: unknown) => {
          if (disconnected) return
          try {
            controller.enqueue(encoder.encode('data: ' + JSON.stringify(payload) + '\n\n'))
          } catch {
            disconnected = true
          }
        }
        emit({ type: 'start' })
        const task = generate((delta) => emit({ type: 'delta', delta }))
          .then((result) => emit({ type: 'done', ...result }))
          .catch(() => emit({ type: 'done', mode: 'offline' }))
          .finally(() => {
            if (!disconnected) controller.close()
          })
        // Finish metering even when the customer closes the chat.
        const runtime = (globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil(task: Promise<void>): void } })
          .EdgeRuntime
        runtime?.waitUntil(task)
      },
      cancel() {
        disconnected = true
      },
    })
    return new Response(body, {
      headers: {
        ...headers,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    })
  } catch (e) {
    console.warn('pilot unavailable', e instanceof Error && /^design-\d+$/.test(e.message) ? e.message : 'lookup')
    return send({ mode: 'offline' })
  }
})

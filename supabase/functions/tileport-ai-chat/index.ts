import { financeQuestion, financeNotice } from './privacy.ts'
import { designRequest, interpret } from './design.ts'
import { events } from './events.ts'
import { lookup, instructions } from './answer.ts'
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
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return send({}, 405)
  const authorization = req.headers.get('authorization') ?? ''
  if (!/^Bearer \S+$/i.test(authorization)) return send({}, 401)
  const userHeaders = { authorization, apikey: env('SUPABASE_ANON_KEY'), 'Content-Type': 'application/json' }
  try {
    async function currentAccess() {
      const response = await fetch(base + '/rest/v1/rpc/tp_ai_access', {
        method: 'POST',
        headers: userHeaders,
        body: '{}',
        signal: AbortSignal.timeout(4000),
      })
      if (!response.ok) return false
      const state = await response.json()
      return state.allowed === true && !state.waiting && !state.reply
        ? state.customer === true
          ? 'customer'
          : 'test'
        : false
    }
    const [auth, access] = await Promise.all([fetch(base + '/auth/v1/user', { headers: userHeaders }), currentAccess()])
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
    if (financeQuestion(question)) return send({ mode: 'restricted', message: financeNotice(question, locale) })
    const key = env('TILEPORT_OPENAI_API_KEY')
    if (!key) return send({ mode: 'offline' })
    const service = env('SUPABASE_SERVICE_ROLE_KEY')
    async function meter(extra: Record<string, number> = {}) {
      const response = await fetch(base + '/rest/v1/rpc/tp_ai_charge', {
        method: 'POST',
        headers: { apikey: service, authorization: 'Bearer ' + service, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid_: id, request_: requestId, ...extra }),
      })
      if (!response.ok) throw Error('meter')
      return response.json()
    }
    const streaming = stream === true && answer === true
    const customer = access === 'customer'
    const pilot = customer || id === '13674a05-5c1a-4f58-be17-727ee6afcd1d'
    const lang = ['zh', 'ru', 'uz', 'en'].includes(locale) ? locale : 'zh'
    const styling = pilot && streaming && designRequest(question, lang, previous)
    async function readCatalog() {
      const response = await fetch(
        base +
          '/rest/v1/rpc/' +
          (customer ? 'tp_customer_ai_catalog' : pilot ? 'tp_tile_catalog' : 'test_stock_catalog'),
        {
          method: 'POST',
          headers: userHeaders,
          body: '{}',
          signal: AbortSignal.timeout(8000),
        },
      )
      if (!response.ok) throw Error('catalog')
      return response.json()
    }
    // Both identity and pilot access have been verified. No paid call before reservation.
    const reservation = meter()
    const design = styling
      ? reservation.then((result) => (result === 'reserved' ? interpret(question, previous, key) : undefined))
      : undefined
    const straightforward =
      streaming && !styling ? lookup(question, lang, previous, readCatalog, undefined, pilot, customer) : undefined
    const catalog = styling ? readCatalog() : undefined
    const [result, parsed, records, ready] = await Promise.all([reservation, design, catalog, straightforward])
    if (result !== 'reserved') return send({ mode: result })
    const found =
      ready ??
      (streaming
        ? await lookup(
            question,
            lang,
            previous,
            records ? async () => records : readCatalog,
            parsed?.prefs,
            pilot,
            customer,
          )
        : null)
    async function generate(push: (delta: string) => void) {
      const payload = found
        ? {
            instructions: instructions(found.demo, !!found.facts.topModel, customer),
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
                schema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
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
      if (!found) return { mode: 'ai', filter: JSON.parse(item.text) }
      if (!received.trim() || received !== item.text) throw Error('partial')
      const { cards, choices, context, language, demo } = found
      return {
        mode: 'ai',
        complete: true,
        prepare: found.prepare,
        accessVerified: true,
        cards,
        choices,
        context,
        language,
        demo,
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

import { it, expect } from 'vitest'
import { events, openingPrefix } from '../supabase/functions/tileport-ai-chat/events'
it('decodes split UTF-8 bytes and CRLF without leaking JSON', async () => {
  const bytes = new TextEncoder().encode(
    'event: response.output_text.delta\r\ndata: {"delta":"查货"}\r\n\r\n: keepalive\ndata: {"type":"done"}\n\ndata: [DONE]\n\n',
  )
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const byte of bytes) c.enqueue(Uint8Array.of(byte))
      c.close()
    },
  })
  const out = []
  for await (const event of events(body)) out.push(event)
  expect(out).toEqual([{ delta: '查货' }, { type: 'done' }])
  expect(openingPrefix('{"opening":"我帮你查')).toBe('我帮你查')
  expect(openingPrefix('{"opening":"还有300箱')).toBe('')
  expect(openingPrefix('{"opening":"我帮你查一下这款砖的库存。","intent":"stock"')).toBe('我帮你查一下这款砖的库存。')
})

// Both OpenAI and the pilot emit one JSON data line per SSE event.
export async function* events(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split('\n')
      buffer = done ? '' : lines.pop()!
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const raw = line.slice(5).trim()
        if (raw && raw !== '[DONE]') yield JSON.parse(raw)
      }
      if (done) break
      if (buffer.length > 128000) throw Error('frame')
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

// Only stream prefixes of verified non-transactional replies. Never expose raw filter JSON.
export const openings = [
  '我帮你查一下这款砖的库存。',
  '我来看看哪些规格有货。',
  '我帮你按整箱算一下用量。',
  '我帮你核对一下等级和色号。',
  '我可以帮你找砖、查库存，也能按面积算箱数。',
  '我想先确认一下你的需求。',
  'Проверю остатки плитки.',
  'Рассчитаю количество коробок.',
  'Уточним ваш запрос.',
  'Ombordagi qoldiqni tekshiraman.',
  'Qutilar sonini hisoblayman.',
  'Aniqlashtirib olaylik.',
  'I’ll check the available stock.',
  'I’ll work out how many boxes you need.',
  'Let’s narrow down your search.',
]
export function openingPrefix(json: string) {
  const prefix = json.match(/^\s*\{\s*"opening"\s*:\s*"([^"\\]*)/)?.[1]
  return prefix && openings.some((s) => s.startsWith(prefix)) ? prefix : ''
}

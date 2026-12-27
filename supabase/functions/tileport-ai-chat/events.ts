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

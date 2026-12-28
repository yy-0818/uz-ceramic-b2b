// A request can stall in auth resolution, preflight, or a pending stream read.
// Abort alone cannot settle an SDK call still waiting for its session.
const idleMs = { connect: 15000, answer: 34000, stream: 12000 }
type Phase = keyof typeof idleMs
export class AssistantTimeout extends Error {
  constructor(readonly phase: Phase) {
    super(phase)
  }
}

export async function withAssistantDeadline<T>(
  controller: AbortController,
  task: (progress: (phase: Phase) => void) => Promise<T>,
) {
  let timer: ReturnType<typeof setTimeout>
  let phase: Phase = 'connect'
  let stop!: () => void
  const timeout = new Promise<never>((_, reject) => {
    stop = () => {
      reject(new AssistantTimeout(phase))
      controller.abort()
    }
  })
  function progress(next: Phase) {
    if (controller.signal.aborted) return
    phase = next
    clearTimeout(timer)
    timer = setTimeout(stop, idleMs[phase])
  }
  const hardLimit = setTimeout(stop, 50000)
  progress('connect')
  try {
    return await Promise.race([task(progress), timeout])
  } finally {
    clearTimeout(timer!)
    clearTimeout(hardLimit)
  }
}

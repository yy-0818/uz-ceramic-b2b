import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMessaging } from '@/composables/chat/messaging'

const api = vi.hoisted(() => ({ rpc: vi.fn(), channel: vi.fn(), removeChannel: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: api }))

function hold() {
  let resolve!: (reply: unknown) => void
  const promise = new Promise((done) => (resolve = done))
  return { promise, resolve }
}
const room = (room: string, latest: number, unread = 0) => ({ room, latest, unread, category: 'support' })
const reads = () => api.rpc.mock.calls.filter(([name]) => name === 'im_inbox').map(([, args]) => args.target)
const flush = () => vi.advanceTimersByTimeAsync(0)
let notify: (event: { new: { room: string } }) => void
let connected: (status: string) => void
const stops: (() => void)[] = []
function connect(service: ReturnType<typeof createMessaging>, user = 'first') {
  stops.push(service.connect(user)!)
}

beforeEach(() => {
  vi.useFakeTimers()
  api.channel.mockImplementation(() => ({
    on(_type: string, _filter: unknown, handler: typeof notify) {
      notify = handler
      return this
    },
    subscribe(handler: typeof connected) {
      connected = handler
      return this
    },
  }))
  api.rpc.mockResolvedValue({ data: [] })
})
afterEach(() => {
  stops.splice(0).forEach((stop) => stop())
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('promotes unsent room reads to a snapshot and retains events arriving after dispatch', async () => {
  const service = createMessaging()
  const first = hold(),
    snapshot = hold(),
    tail = hold()
  api.rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(snapshot.promise).mockReturnValueOnce(tail.promise)
  connect(service)
  await flush()
  const a = service.refresh('A')
  const b = service.refresh('B')
  expect(service.refresh('A')).toBe(a)
  const full = service.refresh()
  expect(service.refresh('B')).toBe(full)
  const settled = vi.fn()
  void Promise.all([a, b, full]).then(settled)
  first.resolve({ data: [] })
  await flush()
  expect(reads()).toEqual([undefined, undefined])
  expect(settled).not.toHaveBeenCalled()
  notify({ new: { room: 'A' } })
  await vi.advanceTimersByTimeAsync(90)
  const last = service.refresh('A')
  snapshot.resolve({ data: [room('A', 1), room('B', 2)] })
  await flush()
  expect(settled).toHaveBeenCalledOnce()
  expect(reads()).toEqual([undefined, undefined, 'A'])
  tail.resolve({ data: [room('A', 3)] })
  await last
  expect(service.rooms.value.map((r) => r.latest)).toEqual([3, 2])
})

it('coalesces offline polling, reconnect and repair behind a stalled read and retries a failed snapshot', async () => {
  const service = createMessaging()
  const first = hold()
  api.rpc.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ error: Error('offline') })
  connect(service)
  await vi.advanceTimersByTimeAsync(46000)
  connected('SUBSCRIBED')
  window.dispatchEvent(new Event('online'))
  const pending = service.refresh()
  expect(reads()).toEqual([undefined])
  first.resolve({ data: [room('A', 1)] })
  await pending
  expect(service.failed.value).toBe(true)
  expect(service.rooms.value[0].latest).toBe(1)
  expect(reads()).toHaveLength(2)
  api.rpc.mockResolvedValueOnce({ data: [room('A', 2)] })
  await vi.advanceTimersByTimeAsync(4000)
  expect(reads()).toHaveLength(3)
  expect(service.failed.value).toBe(false)
  expect(service.rooms.value[0].latest).toBe(2)
})

it('keeps distinct rooms separate, sends once, and acknowledges each latest unread position only once', async () => {
  const service = createMessaging()
  const first = hold()
  api.rpc.mockImplementation((name, args) => {
    if (name !== 'im_inbox') return { data: true }
    if (!args.target) return first.promise
    return { data: [room(args.target, 5, 1)] }
  })
  connect(service)
  await flush()
  const a = service.refresh('A')
  const b = service.refresh('B')
  const sent = service.submit({ target: 'A', nonce: 'sample', content: 'sample' })
  await flush()
  first.resolve({ data: [] })
  await Promise.all([sent, a, b])
  expect(reads()).toEqual([undefined, 'A', 'B'])
  await service.refresh('A')
  expect(api.rpc.mock.calls.filter(([name]) => name === 'im_send')).toHaveLength(1)
  expect(api.rpc.mock.calls.filter(([name]) => name === 'im_ack').map(([, args]) => args)).toEqual([
    { target: 'A', position_: 5, opened: false },
    { target: 'B', position_: 5, opened: false },
  ])
  expect(service.outbox.value).toEqual([])
})

it('isolates in-flight and pending reads, realtime timers and failures across account changes', async () => {
  const service = createMessaging()
  const old = hold()
  api.rpc.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ data: [room('new', 4)] })
  connect(service)
  await flush()
  const stale = service.refresh('old')
  notify({ new: { room: 'old' } })
  connect(service, 'second')
  await service.refresh()
  old.resolve({ error: Error('stale') })
  await stale
  await vi.advanceTimersByTimeAsync(100)
  expect(reads()).toEqual([undefined, undefined])
  expect(service.rooms.value.map((r) => r.room)).toEqual(['new'])
  expect(service.failed.value).toBe(false)
})

it('ignores late send and delivery failures from the previous login', async () => {
  const service = createMessaging()
  const oldAck = hold(),
    oldSend = hold(),
    newSend = hold()
  const message = { target: 'A', nonce: 'same', content: 'test' }
  const unread = { data: [room('A', 8, 1)] }
  api.rpc
    .mockResolvedValueOnce(unread)
    .mockReturnValueOnce(oldAck.promise)
    .mockReturnValueOnce(oldSend.promise)
    .mockResolvedValueOnce(unread)
    .mockResolvedValueOnce({ data: true })
    .mockReturnValueOnce(newSend.promise)
    .mockResolvedValue(unread)
  connect(service)
  await flush()
  const old = service.submit(message)
  connect(service, 'second')
  await flush()
  const current = service.submit(message)
  oldAck.resolve({ error: Error('old ack') })
  oldSend.resolve({ error: Error('old send') })
  await old
  expect(service.outbox.value[0].failed).toBe(false)
  newSend.resolve({ data: true })
  await current
  expect(service.outbox.value).toEqual([])
  expect(api.rpc.mock.calls.filter(([name]) => name === 'im_ack')).toHaveLength(2)
  expect(api.rpc.mock.calls.filter(([name]) => name === 'im_send')).toHaveLength(2)
})

import type { loginStages } from './loginStages'
type Trace = {
  network_retry_count: number
  attempts: number
  edgeStart?: number
  edge?: number
  handler?: number
  ledger?: number
  first_request?: boolean
  request_id?: string
}
let trace: Trace = { attempts: 0, network_retry_count: 0 }
export function beginLoginTrace() {
  trace = { attempts: 0, network_retry_count: 0 }
  return trace
}

// Only log the authenticated live read. Never collect headers containing credentials or the body.
export function observeLoginRead(body: BodyInit | null | undefined, retry = false) {
  if (typeof body !== 'string') return
  try {
    const parsed = JSON.parse(body)
    if (parsed.action !== 'list' || parsed.loginOnly !== true) return
  } catch {
    return
  }
  const active = trace
  active.edgeStart ??= performance.now()
  active.attempts++
  if (retry) active.network_retry_count++
  return (response: Response) => {
    active.edge = Math.round(performance.now() - active.edgeStart!)
    const timing = response.headers.get('server-timing') ?? ''
    const values = Object.fromEntries(Array.from(timing.matchAll(/(\w+);dur=(\d+)/g), (m) => [m[1], Number(m[2])]))
    active.handler = values.handler
    active.ledger = values.ledger_total
    active.first_request = values.first === undefined ? undefined : values.first === 1
    const id = response.headers.get('sb-request-id')
    if (id && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) active.request_id = id
  }
}

export function sampleSource() {
  if (navigator.webdriver) {
    return (window as Window & { __catalogWeakNetwork?: boolean }).__catalogWeakNetwork ? 'weak_network' : 'automation'
  }
  return 'browser'
}

export function loginMetrics(
  sample: {
    start: number
    auth: number
    profile: number
    cached: boolean
    trace: Trace
    stages: ReturnType<typeof loginStages>
  },
  outcome: 'paint' | 'profile_error' | 'catalog_error',
) {
  const {
    start,
    auth,
    profile,
    cached,
    trace: { edgeStart, ...fields },
  } = sample
  const end = performance.now()
  const stages = sample.stages.finish(end, outcome === 'paint')
  const startup = performance
    .getEntriesByType('resource')
    .find((r) => r.startTime >= start && r.name.includes('/rpc/catalog_startup'))
  return {
    ...fields,
    ...stages,

    source: sampleSource(),
    mobile: window.innerWidth < 768,
    cached,
    auth,
    profile,
    outcome,
    total: Math.round(end - start),
    startup: startup ? Math.round(startup.duration) : undefined,
    edge_offset: edgeStart === undefined ? undefined : Math.max(0, Math.round(edgeStart - start - auth)),
  }
}

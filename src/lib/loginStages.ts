// Parallel downloads contribute wall time once. Never persist resource URLs.
export function occupied(entries: PerformanceEntry[], start: number, end: number) {
  let cursor = start
  let ms = 0
  for (const e of [...entries].sort((a, b) => a.startTime - b.startTime)) {
    const stop = Math.min(end, e.startTime + e.duration)
    ms += Math.max(0, stop - Math.max(cursor, e.startTime))
    cursor = Math.max(cursor, stop)
  }
  return Math.round(ms)
}

export function loginStages(start: number) {
  let hiddenAt = document.hidden ? start : undefined
  let hidden = 0,
    changes = 0
  let routeStart: number | undefined, route: number | undefined, ready: number | undefined
  let observer: PerformanceObserver | undefined
  const tasks: PerformanceEntry[] = []
  try {
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      observer = new PerformanceObserver((list) => tasks.push(...list.getEntries()))
      observer.observe({ type: 'longtask' })
    }
  } catch {
    observer = undefined
  }
  let resume: (() => void) | undefined
  function visibility() {
    const now = performance.now()
    if (document.hidden === (hiddenAt !== undefined)) return
    changes++
    if (hiddenAt !== undefined) hidden += now - hiddenAt
    hiddenAt = document.hidden ? now : undefined
    if (!document.hidden) resume?.()
  }
  document.addEventListener('visibilitychange', visibility)
  function stop() {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', visibility)
    observer?.disconnect()
    resume = undefined
    if (active === api) active = undefined
  }
  const timer = setTimeout(stop, 300000)
  const api = {
    stop,
    routeStart() {
      routeStart = performance.now()
    },
    routed() {
      if (routeStart !== undefined) route = Math.round(performance.now() - routeStart)
    },
    ready(callback: () => void) {
      ready ??= performance.now()
      resume = callback
      if (!document.hidden) callback()
    },
    finish(end: number, paint: boolean) {
      const total = Math.round(end - start)
      const background = Math.round(hidden + (hiddenAt === undefined ? 0 : end - hiddenAt))
      const catalog = ready === undefined ? undefined : Math.round(ready - start)
      if (observer) tasks.push(...observer.takeRecords())
      stop()
      const chunks = performance
        .getEntriesByType('resource')
        .filter(
          (e) =>
            e.startTime >= start &&
            e.name.startsWith(location.origin + '/assets/') &&
            /\.(js|css)([?#]|$)/.test(e.name),
        )
      return {
        hidden_ms: background,
        foreground_ms: total - background,
        visibility_changes: changes,
        route_ms: route,
        catalog_ready_ms: catalog,
        render_ms: paint && catalog !== undefined ? total - catalog : undefined,
        chunk_load_ms: occupied(chunks, start, end),
        long_task_ms: observer ? occupied(tasks, start, end) : undefined,
      }
    },
  }
  return api
}
let active: ReturnType<typeof loginStages> | undefined
export function startStages(start: number) {
  active?.stop()
  active = loginStages(start)
  return active
}
export function loginRouting() {
  active?.routeStart()
}
export function loginRouted(catalog: boolean) {
  if (catalog) active?.routed()
  else active?.stop()
}
export function tracking(stages: ReturnType<typeof loginStages>) {
  return stages === active
}

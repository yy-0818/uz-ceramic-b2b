import { afterEach, expect, it, vi } from 'vitest'
import { loginRouted, loginRouting, occupied, startStages, tracking } from '@/lib/loginStages'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
function setup() {
  const doc = Object.assign(new EventTarget(), { hidden: false })
  vi.stubGlobal('document', doc)
  vi.stubGlobal('PerformanceObserver', undefined)
  let now = 100
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([])
  const stages = startStages(now)
  return {
    stages,
    at: (t: number, hidden?: boolean) => {
      now = t
      if (hidden !== undefined) {
        doc.hidden = hidden
        doc.dispatchEvent(new Event('visibilitychange'))
      }
    },
  }
}
it('resumes paint after backgrounding and separates hidden time from foreground time', () => {
  const { at, stages } = setup()
  at(200)
  loginRouting()
  at(260)
  loginRouted(true)
  at(300, true)
  const resume = vi.fn()
  at(400)
  stages.ready(resume)
  expect(resume).not.toHaveBeenCalled()
  at(50300, false)
  expect(resume).toHaveBeenCalledOnce()
  expect(stages.finish(50400, true)).toEqual({
    hidden_ms: 50000,
    foreground_ms: 300,
    visibility_changes: 2,
    route_ms: 60,
    chunk_load_ms: 0,
    catalog_ready_ms: 300,
    render_ms: 50000,
    long_task_ms: undefined,
  })
  at(50500, true)
  at(50600, false)
  expect(resume).toHaveBeenCalledOnce()
})
it('does not leak previous sessions or report missing stages as zero', () => {
  const { stages, at } = setup()
  at(150, true)
  loginRouted(false)
  expect(tracking(stages)).toBe(false)
  at(200, false)
  const next = startStages(200)
  expect(next.finish(300, false)).toMatchObject({
    hidden_ms: 0,
    foreground_ms: 100,
    route_ms: undefined,
    render_ms: undefined,
    catalog_ready_ms: undefined,
  })
})
it('clips and de-duplicates concurrent downloads and tasks', () => {
  expect(
    occupied(
      [
        { startTime: 80, duration: 80 },
        { startTime: 0, duration: 100 },
        { startTime: 180, duration: 30 },
      ] as PerformanceEntry[],
      50,
      200,
    ),
  ).toBe(130)
})

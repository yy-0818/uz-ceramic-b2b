import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const sdk = {
  init: vi.fn(),
  browserTracingIntegration: vi.fn(() => 'tracing'),
  replayIntegration: vi.fn(() => 'replay'),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  setUser: vi.fn(),
}
const loadSdk = vi.fn(() => sdk)
const app = createApp({})
const router = createRouter({ history: createMemoryHistory(), routes: [] })

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubEnv('VITE_SENTRY_DSN', 'https://test@example.org/1')
  vi.stubEnv('VITE_SENTRY_ENVIRONMENT', 'production')
  vi.doMock('@sentry/vue', loadSdk)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.doUnmock('@sentry/vue')
})

it('keeps startup synchronous and skips the SDK when the DSN is blank', async () => {
  vi.stubEnv('VITE_SENTRY_DSN', '  ')
  const { initSentry, reportError } = await import('@/lib/sentry')
  expect(initSentry({ app, router })).toBeUndefined()
  reportError(new Error('offline'))
  expect(loadSdk).not.toHaveBeenCalled()
})

it('sets up tracing and replay once and forwards reports after initialization', async () => {
  const { initSentry, reportError, setUserContext } = await import('@/lib/sentry')
  await Promise.all([initSentry({ app, router }), initSentry({ app, router })])
  expect(sdk.init).toHaveBeenCalledTimes(1)
  expect(sdk.init).toHaveBeenCalledWith(expect.objectContaining({ app, integrations: ['tracing', 'replay'] }))
  expect(sdk.browserTracingIntegration).toHaveBeenCalledWith({ router })
  const error = new Error('upload failed')
  reportError(error, { source: 'upload' })
  setUserContext(null)
  expect(sdk.captureException).toHaveBeenCalledWith(error, { extra: { source: 'upload' } })
  expect(sdk.setUser).toHaveBeenCalledWith(null)
})

it.each(['load', 'init'])('unblocks app startup when SDK %s fails', async (step) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const fail = () => {
    throw new Error('unavailable')
  }
  if (step === 'load') loadSdk.mockImplementationOnce(fail)
  else sdk.init.mockImplementationOnce(fail)
  const { initSentry, reportMessage } = await import('@/lib/sentry')
  await expect(initSentry({ app, router })).resolves.toBeUndefined()
  reportMessage('started')
  expect(sdk.captureMessage).not.toHaveBeenCalled()
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'

const mocks = vi.hoisted(() => {
  const state: {
    appUser: { value: { id: string } | null }
    channels: any[]
    removalGate: Promise<void> | null
  } = {
    appUser: { value: { id: 'first' } },
    channels: [],
    removalGate: null,
  }

  const supabase = {
    channel: vi.fn((topic: string) => {
      const fullTopic = `realtime:${topic}`
      const existing = state.channels.find((candidate) => !candidate.removed && candidate.topic === fullTopic)
      if (existing) return existing

      const channel: any = {
        topic: fullTopic,
        removed: false,
        subscribed: false,
        callbackCount: 0,
      }
      channel.on = vi.fn(() => {
        if (channel.subscribed) {
          throw new Error(`cannot add postgres_changes callbacks for ${channel.topic} after subscribe().`)
        }
        channel.callbackCount += 1
        return channel
      })
      channel.subscribe = vi.fn(() => {
        channel.subscribed = true
        return channel
      })
      state.channels.push(channel)
      return channel
    }),
    removeChannel: vi.fn(async (channel: any) => {
      if (state.removalGate) await state.removalGate
      channel.removed = true
      state.channels = state.channels.filter((candidate) => candidate !== channel)
      return 'ok'
    }),
    getChannels: vi.fn(() => state.channels),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  }

  return { state, supabase }
})

vi.mock('@/composables/useAuth', () => ({
  useAuth: () => ({ appUser: mocks.state.appUser }),
}))

vi.mock('@/lib/supabase', () => ({ supabase: mocks.supabase }))

describe('useNotifications realtime lifecycle', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.state.appUser.value = { id: 'first' }
    mocks.state.channels = []
    mocks.state.removalGate = null
    const storage = new Map<string, string>()
    const localStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
      clear: () => storage.clear(),
    }
    Object.defineProperty(window, 'localStorage', { value: localStorage, configurable: true })
  })

  it('serializes concurrent account switches before adding callbacks', async () => {
    const { useNotifications } = await import('@/composables/useNotifications')
    let notifications: ReturnType<typeof useNotifications> | undefined
    const wrapper = mount(
      defineComponent({
        setup() {
          notifications = useNotifications()
          return () => h('div')
        },
      }),
    )

    await notifications!.ensureSubscribed()
    expect(mocks.state.channels).toHaveLength(1)

    let releaseRemoval!: () => void
    mocks.state.removalGate = new Promise<void>((resolve) => {
      releaseRemoval = resolve
    })
    mocks.state.appUser.value = { id: 'second' }

    const first = notifications!.ensureSubscribed()
    const second = notifications!.ensureSubscribed()
    await vi.waitFor(() => expect(mocks.supabase.removeChannel).toHaveBeenCalledTimes(1))
    releaseRemoval()

    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined])
    expect(mocks.supabase.channel).toHaveBeenCalledTimes(2)
    expect(mocks.state.channels).toHaveLength(1)
    expect(mocks.state.channels[0].topic).toBe('realtime:notifications:second')
    expect(mocks.state.channels[0].callbackCount).toBe(2)
    expect(mocks.state.channels[0].subscribe).toHaveBeenCalledTimes(1)

    wrapper.unmount()
  })
})

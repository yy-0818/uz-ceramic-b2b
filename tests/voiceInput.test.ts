import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import VoiceInput from '@/components/chat/VoiceInput.vue'
vi.mock('@/lib/i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
afterEach(() => {
  vi.unstubAllGlobals()
})
it('previews before sending and releases the microphone on stop and room change', async () => {
  const stop = vi.fn(),
    revokeObjectURL = vi.fn()
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) } })
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:voice', revokeObjectURL })
  vi.stubGlobal(
    'MediaRecorder',
    class {
      static isTypeSupported(type: string) {
        return type === 'audio/webm'
      }
      constructor(public stream: MediaStream) {}
      state = 'inactive'
      ondataavailable!: (e: { data: Blob }) => void
      onstop!: () => void
      start() {
        this.state = 'recording'
      }
      stop() {
        this.state = 'inactive'
        queueMicrotask(() => {
          this.ondataavailable({ data: new Blob(['test']) })
          this.onstop()
        })
      }
    },
  )
  const onSend = vi.fn()
  const wrapper = mount(VoiceInput, { props: { onSend } })
  const click = async (label: string) => {
    await wrapper.get('[aria-label="chat.' + label + '"]').trigger('click')
    await flushPromises()
  }
  await click('voice')
  await click('stopRecording')
  expect(stop).toHaveBeenCalledTimes(1)
  expect(wrapper.get('audio').attributes('src')).toBe('blob:voice')
  expect(wrapper.emitted('send')).toBeUndefined()
  await click('send')
  expect(wrapper.emitted('send')?.[0]?.[0]).toMatchObject({ type: 'audio/webm', size: 4 })
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:voice')
  await click('voice')
  wrapper.unmount()
  await flushPromises()
  expect(stop).toHaveBeenCalledTimes(2)
  expect(onSend).toHaveBeenCalledTimes(1)
})

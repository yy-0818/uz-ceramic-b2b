import { afterEach, describe, expect, it, vi } from 'vitest'
import { cancelConfirmations, confirmAction, notify, promptAction, useFeedback } from '@/composables/useFeedback'

const feedback = useFeedback()
afterEach(() => {
  cancelConfirmations()
  for (const message of feedback.messages.value) feedback.dismiss(message.id)
  vi.useRealTimers()
})

describe('shared UI feedback', () => {
  it('resolves concurrent confirmation requests in order without replacing an unanswered action', async () => {
    const first = confirmAction({ title: 'Disable first account' })
    const second = confirmAction({ title: 'Disable second account' })
    expect(feedback.confirmation.value?.title).toBe('Disable first account')
    feedback.answerConfirmation(false)
    await expect(first).resolves.toBe(false)
    expect(feedback.confirmation.value?.title).toBe('Disable second account')
    feedback.answerConfirmation(true)
    await expect(second).resolves.toBe(true)
  })

  it('cancels queued actions on navigation and returns user input only after confirmation', async () => {
    const first = confirmAction({ title: 'Disable account' })
    const second = confirmAction({ title: 'Delete image' })
    cancelConfirmations()
    await expect(first).resolves.toBe(false)
    await expect(second).resolves.toBe(false)
    const input = promptAction({ title: 'Message', inputLabel: 'Message' })
    feedback.answerConfirmation(true, 'Delivery tomorrow')
    await expect(input).resolves.toBe('Delivery tomorrow')
    expect(feedback.confirmation.value).toBeNull()
  })

  it('limits notification buildup and automatically dismisses transient messages', () => {
    vi.useFakeTimers()
    for (let index = 0; index < 6; index++) notify.success(`Saved ${index}`)
    expect(feedback.messages.value).toHaveLength(4)
    expect(feedback.messages.value[0]?.message).toBe('Saved 2')
    vi.advanceTimersByTime(4200)
    expect(feedback.messages.value).toHaveLength(0)
  })
})

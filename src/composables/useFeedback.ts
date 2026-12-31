import { readonly, ref } from 'vue'

type ToastTone = 'success' | 'error' | 'info'
interface ToastMessage {
  id: number
  tone: ToastTone
  message: string
}
interface ConfirmOptions {
  title: string
  description?: string
  confirmText?: string
  cancelText?: string
  hideHint?: boolean
  destructive?: boolean
  inputLabel?: string
  inputPlaceholder?: string
}
type PendingConfirmation = ConfirmOptions & { resolve: (accepted: boolean, value?: string) => void }
const messages = ref<ToastMessage[]>([])
const confirmation = ref<PendingConfirmation | null>(null)
const queue: PendingConfirmation[] = []
const timers = new Map<number, ReturnType<typeof setTimeout>>()
let nextId = 0

function dismiss(id: number) {
  clearTimeout(timers.get(id))
  timers.delete(id)
  messages.value = messages.value.filter((message) => message.id !== id)
}
function show(tone: ToastTone, message: string) {
  const id = ++nextId
  messages.value.push({ id, tone, message })
  if (messages.value.length > 4) dismiss(messages.value[0]!.id)
  timers.set(
    id,
    setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4200),
  )
}
export const notify = {
  success: (message: string) => show('success', message),
  error: (message: string) => show('error', message),
  info: (message: string) => show('info', message),
}
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const pending = { ...options, resolve }
    if (confirmation.value) queue.push(pending)
    else confirmation.value = pending
  })
}
export function promptAction(options: ConfirmOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const pending = {
      ...options,
      resolve: (accepted: boolean, value?: string) => resolve(accepted ? (value ?? '') : null),
    }
    if (confirmation.value) queue.push(pending)
    else confirmation.value = pending
  })
}
function answerConfirmation(accepted: boolean, value?: string) {
  const pending = confirmation.value
  confirmation.value = queue.shift() ?? null
  pending?.resolve(accepted, value)
}
export function cancelConfirmations() {
  const current = confirmation.value
  confirmation.value = null
  current?.resolve(false)
  for (const pending of queue.splice(0)) pending.resolve(false)
}
export function useFeedback() {
  return { messages: readonly(messages), confirmation: readonly(confirmation), dismiss, answerConfirmation }
}

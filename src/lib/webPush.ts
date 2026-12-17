import { ref } from 'vue'
import { supabase } from './supabase'

import type { Database } from '@/types/database'
type Procedures = Database['public']['Functions']
function pushRpc<K extends 'push_register' | 'push_unregister' | 'push_test'>(name: K, args: Procedures[K]['Args']) {
  return supabase.rpc(name, args as never)
}

// Only an explicit login starts onboarding. Session refreshes must stay silent.
let loginOwner: string | undefined
export function markPushLogin(owner: string) {
  loginOwner = owner
}
export function consumePushLogin(owner: string) {
  const matches = loginOwner === owner
  loginOwner = undefined
  return matches
}

const storageKey = 'zp.push.owner'
export const pushEnabled = ref(false)
export const pushBusy = ref(false)
export const pushError = ref(false)
export const pushSupported =
  typeof window !== 'undefined' && 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator

export async function disablePush(keepPreference = false) {
  pushEnabled.value = false
  if (!keepPreference) localStorage.removeItem(storageKey)
  if (!pushSupported) return
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  const removed = await sub.unsubscribe().catch(() => false)
  const { error } = await pushRpc('push_unregister', { url: sub.endpoint })
  if (error && !removed) throw error
}

export async function configurePush(owner: string, lang: string, manual = false) {
  if (!pushSupported || pushBusy.value) return
  pushBusy.value = true
  pushError.value = false
  try {
    const previous = localStorage.getItem(storageKey)
    if (previous && previous !== owner) await disablePush()
    if (manual && pushEnabled.value) {
      await disablePush()
      return
    }
    if (!manual && previous !== owner) return
    if ((manual ? await Notification.requestPermission() : Notification.permission) !== 'granted') {
      await disablePush()
      throw new Error('Permission required')
    }
    await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => setTimeout(reject, 10000)),
    ])
    const { data, error } = await supabase.functions.invoke('web-push', { method: 'GET' })
    if (error || !data?.key) throw new Error('Push unavailable')
    let sub = await reg.pushManager.getSubscription()
    if (sub && previous !== owner) {
      await sub.unsubscribe()
      sub = null
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: data.key })
    const keys = sub.toJSON().keys
    if (!keys) throw new Error('Missing push keys')
    const session = (await supabase.auth.getSession()).data.session
    if (session?.user.id !== owner) {
      await sub.unsubscribe()
      return
    }
    const result = await pushRpc('push_register', {
      url: sub.endpoint,
      dh: keys.p256dh,
      secret: keys.auth,
      language_code: lang,
    })
    if (result.error) throw result.error
    localStorage.setItem(storageKey, owner)
    pushEnabled.value = true
  } catch {
    pushEnabled.value = false
    pushError.value = true
  } finally {
    pushBusy.value = false
  }
}

export async function testPush() {
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) throw new Error('Missing subscription')
  const { data, error } = await pushRpc('push_test', { url: sub.endpoint })
  if (error) throw error
  return Boolean(data)
}

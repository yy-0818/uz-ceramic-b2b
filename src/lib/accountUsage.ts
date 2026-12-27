import { onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'
export interface Usage {
  id: string
  account_id: string
  email: string
  name: string | null
  disabled: boolean
  created_at: string
  login: string | null
  seen: string | null
  device: string | null
  devices: number
  first_login: string | null
  logins: number
  days: Record<number, number>
  orders: number
  page: string | null
  at: string | null
  recent?: { at: string; page: string }[]
}
export interface Login {
  uid: string
  started: string
  device: string
}
export async function readUsage<T>(
  mode = 'summary',
  target: string | null = null,
  page_no = 0,
  scope_ids: string[] | null = null,
) {
  const { data, error } = await supabase.rpc('account_usage' as never, { mode, target, page_no, scope_ids } as never)
  if (error || !Array.isArray(data)) throw error ?? new Error()
  return data as T[]
}
export function useSummary() {
  const rows = ref<Usage[]>([]),
    failed = ref(false),
    ready = ref(false)
  let pending: Promise<void> | undefined
  function refresh() {
    if (document.hidden) return
    return (pending ??= load())
  }
  async function load() {
    try {
      rows.value = await readUsage<Usage>()
      failed.value = false
      ready.value = true
    } catch {
      failed.value = true
      rows.value = []
    } finally {
      pending = undefined
    }
  }
  void refresh()
  const timer = setInterval(refresh, 30000)
  document.addEventListener('visibilitychange', refresh)
  onUnmounted(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', refresh)
  })
  return { rows, failed, ready, refresh }
}
export function deviceName(ua: string) {
  const os = ['iPhone', 'iPad', 'Android', 'Windows', 'Macintosh', 'Linux'].find((v) => ua.includes(v)) || ''
  const browser = /Edg/.test(ua)
    ? 'Edge'
    : /Firefox|FxiOS/.test(ua)
      ? 'Firefox'
      : /Chrome|CriOS/.test(ua)
        ? 'Chrome'
        : /Safari/.test(ua)
          ? 'Safari'
          : 'Web'
  return [os, browser].filter(Boolean).join(' · ')
}
export function useUsageTracking(customer: () => string | undefined) {
  const route = useRoute()
  watch(
    customer,
    (id, _, cleanup) => {
      if (!id) return
      function track(event: Event) {
        void Promise.resolve()
          .then(() => supabase.rpc('usage_signal' as never, (event as CustomEvent).detail as never))
          .catch(() => {})
      }
      window.addEventListener('tp:interest', track)
      const device_name = deviceName(navigator.userAgent)
      let timer: number | undefined,
        last = 0
      function send(view: boolean) {
        if (document.hidden || !route.path.slice(1)) return
        last = Date.now()
        const view_name = view
          ? route.query.product || route.query.model
            ? 'product'
            : route.path.split('/')[1]
          : null
        void supabase.rpc('record_usage' as never, { device_name, view_name } as never).then(
          () => {},
          () => {},
        )
      }
      function visit() {
        clearTimeout(timer)
        timer = window.setTimeout(() => send(true), 250)
      }
      function activity() {
        if (Date.now() - last > 30000) send(false)
      }
      const stop = watch(() => route.fullPath, visit, { immediate: true })
      document.addEventListener('visibilitychange', visit)
      const inputs = ['pointerdown', 'keydown', 'scroll', 'touchmove']
      inputs.forEach((e) => document.addEventListener(e, activity, true))
      cleanup(() => {
        window.removeEventListener('tp:interest', track)
        stop()
        clearTimeout(timer)
        document.removeEventListener('visibilitychange', visit)
        inputs.forEach((e) => document.removeEventListener(e, activity, true))
      })
    },
    { immediate: true },
  )
}
export const stamp = (s: string | null) => (s ? Date.parse(s) : 0)
export function status(u: Usage, now: number) {
  if (u.disabled) return 'disabled'
  if (!u.seen) return u.login ? 'unknown' : 'never'
  const age = now - stamp(u.seen)
  return age < 60000 && u.devices > 0 ? 'online' : age < 300000 ? 'away' : age >= 30 * 86400000 ? 'idle' : 'offline'
}
export const week = (u: Usage) => Object.keys(u.days).filter((x) => Number(x) < 7).length
export function summary(rows: Usage[], now: number) {
  const enabled = rows.filter((u) => !u.disabled)
  const active = enabled.filter(week).length
  return {
    total: enabled.length,
    active,
    online: enabled.filter((u) => status(u, now) === 'online').length,
    rate: enabled.length ? Math.round((active * 100) / enabled.length) : 0,
    last: enabled
      .map((u) => u.seen)
      .filter((value): value is string => !!value)
      .sort((a, b) => stamp(a) - stamp(b))
      .at(-1),
  }
}

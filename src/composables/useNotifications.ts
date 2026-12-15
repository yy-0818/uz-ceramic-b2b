import { invalidatePages } from '@/lib/pageCache'
/**
 * useNotifications — 通知中心 composable
 * - fetchList: 拉最近 N 条
 * - fetchUnreadCount: 未读数
 * - markRead / markAllRead
 * - realtime subscribe: 新通知进来 → 加进 list + 触发浏览器 Notification
 * - 用户切换 / 登出时自动停止订阅
 */
import { ref, computed, onBeforeUnmount } from 'vue'
import { supabase } from '@/lib/supabase'
import { useI18n } from '@/lib/i18n'
import { useAuth } from './useAuth'

export interface Notification {
  id: string
  kind: 'stock_receipt' | 'chat_message' | 'order_status' | 'staff_assigned' | 'staff_transferred' | 'system'
  title: string
  body: string
  link: string | null
  payload: Record<string, any>
  read_at: string | null
  created_at: string
}

const BROWSER_NOTIFY_KEY = 'chat.notifications.browser_enabled'

let _singleton: ReturnType<typeof create> | null = null

export function useNotifications() {
  if (_singleton) return _singleton
  _singleton = create()
  return _singleton
}

function create() {
  const { appUser } = useAuth()

  const list = ref<Notification[]>([])
  const unread = ref(0)
  const loading = ref(false)
  const duringRead = new Map<string, Notification>()
  function remember(notification: Notification) {
    if (loading.value) duringRead.set(notification.id, notification)
  }
  let listVersion = 0
  let countVersion = 0
  let channel: ReturnType<typeof supabase.channel> | null = null
  let currentUid: string | null = null

  // NotificationBell and NotificationsPage can mount together. Serialize all
  // channel changes so a second caller cannot reuse a channel while the first
  // caller is still removing or subscribing it.
  let lifecycleQueue = Promise.resolve()

  const runLifecycle = async <T>(operation: () => Promise<T> | T): Promise<T> => {
    const previous = lifecycleQueue
    let release!: () => void
    lifecycleQueue = new Promise<void>((resolve) => {
      release = resolve
    })

    await previous
    try {
      return await operation()
    } finally {
      release()
    }
  }

  const removeActiveChannel = async () => {
    recent = undefined
    const activeChannel = channel
    channel = null
    currentUid = null
    if (!activeChannel) return

    try {
      await supabase.removeChannel(activeChannel)
    } catch {
      /* ignore */
    }
  }

  // Reuse the live list, including optimistic reads and realtime arrivals.
  let recent: { uid: string; limit: number; until: number } | undefined
  const fetchList = async (limit = 50, onlyUnread = false, reuse = false): Promise<Notification[]> => {
    if (!appUser.value?.id) return []
    const uid = appUser.value.id
    if (reuse && !onlyUnread && recent?.uid === uid && recent.limit >= limit && Date.now() < recent.until)
      return list.value
    recent = undefined
    const version = ++listVersion
    duringRead.clear()
    loading.value = true
    try {
      const { data, error } = await (supabase as any).rpc('rpc_notifications_list', {
        p_limit: limit,
        p_only_unread: onlyUnread,
      })
      if (error) throw error
      if (uid !== appUser.value?.id || version !== listVersion) return []
      const rows = new Map<string, Notification>()
      for (const row of (data ?? []) as Notification[]) rows.set(row.id, row)
      for (const row of duringRead.values()) rows.set(row.id, row)
      list.value = [...rows.values()]
        .filter((row) => !onlyUnread || !row.read_at)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, limit)
      if (!onlyUnread) recent = { uid, limit, until: Date.now() + 30000 }
      return list.value
    } finally {
      if (version === listVersion) {
        loading.value = false
        duringRead.clear()
      }
    }
  }

  const fetchUnreadCount = async (): Promise<number> => {
    if (!appUser.value?.id) return 0
    const uid = appUser.value.id
    const version = ++countVersion
    const { data, error } = await (supabase as any).rpc('rpc_notifications_unread_count')
    if (uid !== appUser.value?.id || version !== countVersion) return unread.value
    if (error) {
      console.warn('[notifications] unread_count failed', error)
      return unread.value
    }
    unread.value = (data ?? 0) as number
    return unread.value
  }

  const markRead = async (id: string): Promise<void> => {
    const before = list.value.find((n) => n.id === id)
    const uid = appUser.value?.id
    const now = new Date().toISOString()
    const idx = list.value.findIndex((n) => n.id === id)
    if (idx >= 0 && !list.value[idx].read_at) {
      const n = list.value[idx]
      list.value[idx] = { ...n, read_at: now }
      remember(list.value[idx])
      countVersion++
      unread.value = Math.max(unread.value - 1, 0)
    }
    try {
      const { error } = await (supabase as any).rpc('rpc_notifications_mark_read', { p_id: id })
      if (error) throw error
    } catch (e) {
      if (uid !== appUser.value?.id) throw e
      if (before) list.value = list.value.map((n) => (n.id === id && n.read_at === now ? before : n))
      for (const row of list.value) remember(row)
      await fetchUnreadCount()
      throw e
    }
  }

  const markAllRead = async (): Promise<number> => {
    const uid = appUser.value?.id
    const before = new Map(list.value.filter((n) => !n.read_at).map((n) => [n.id, n]))
    const now = new Date().toISOString()
    list.value = list.value.map((n) => (n.read_at ? n : { ...n, read_at: now }))
    for (const row of list.value) remember(row)
    countVersion++
    unread.value = 0
    try {
      const { data, error } = await (supabase as any).rpc('rpc_notifications_mark_all_read')
      if (error) throw error
      return (data ?? 0) as number
    } catch (e) {
      if (uid !== appUser.value?.id) throw e
      list.value = list.value.map((n) => (n.read_at === now ? (before.get(n.id) ?? n) : n))
      for (const row of list.value) remember(row)
      await fetchUnreadCount()
      throw e
    }
  }

  const ensureSubscribed = async () => {
    await runLifecycle(async () => {
      const uid = appUser.value?.id
      if (!uid) {
        await removeActiveChannel()
        list.value = []
        unread.value = 0
        return
      }
      if (channel && currentUid === uid) return
      if (currentUid && currentUid !== uid) {
        listVersion++
        countVersion++
        loading.value = false
        list.value = []
        unread.value = 0
      }

      await removeActiveChannel()

      // The account can change while removeChannel is awaiting the socket
      // teardown. Subscribe only for the identity that is current now.
      const latestUid = appUser.value?.id
      if (!latestUid) {
        list.value = []
        unread.value = 0
        return
      }

      // A hot-reloaded module or a failed previous teardown can leave a
      // channel with this topic in the Supabase client even though the local
      // singleton no longer owns it. Remove it before channel() reuses it.
      const topic = `realtime:notifications:${latestUid}`
      let existingChannels: ReturnType<typeof supabase.getChannels> = []
      try {
        const channels = supabase.getChannels()
        existingChannels = Array.isArray(channels) ? channels : []
      } catch {
        /* the disabled Supabase client exposes a non-array proxy */
      }
      for (const staleChannel of existingChannels.filter((candidate) => candidate.topic === topic)) {
        try {
          await supabase.removeChannel(staleChannel)
        } catch {
          /* ignore */
        }
      }

      const nextChannel = supabase.channel(`notifications:${latestUid}`)
      try {
        nextChannel
          .on(
            'postgres_changes' as any,
            { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${latestUid}` },
            (payload: any) => {
              const n = payload?.new as Notification
              if (!n || channel !== nextChannel || appUser.value?.id !== latestUid) return
              if (n.kind === 'stock_receipt') invalidatePages('receipts', 'inventory')
              if (n.kind === 'order_status') invalidatePages('orders', 'inventory', 'balances')
              // 避免重复
              if (list.value.some((x) => x.id === n.id)) return
              countVersion++
              remember(n)
              list.value = [n, ...list.value].slice(0, Math.max(100, recent?.limit ?? 0))
              if (!n.read_at) {
                unread.value += 1
                maybeBrowserNotify(n)
              }
            },
          )
          .on(
            'postgres_changes' as any,
            { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${latestUid}` },
            (payload: any) => {
              const n = payload?.new as Notification
              if (!n || channel !== nextChannel || appUser.value?.id !== latestUid) return
              countVersion++
              remember(n)
              const idx = list.value.findIndex((x) => x.id === n.id)
              if (idx >= 0) {
                if (!list.value[idx].read_at && n.read_at) unread.value = Math.max(0, unread.value - 1)
                list.value[idx] = n
              } else void fetchUnreadCount()
            },
          )

        channel = nextChannel
        currentUid = latestUid
        nextChannel.subscribe()
      } catch (error) {
        try {
          await supabase.removeChannel(nextChannel)
        } catch {
          /* ignore */
        }
        channel = null
        currentUid = null
        throw error
      }
    })
  }

  const stop = async () => {
    listVersion++
    countVersion++
    loading.value = false
    await runLifecycle(async () => {
      await removeActiveChannel()
      list.value = []
      unread.value = 0
    })
  }

  onBeforeUnmount(() => {
    // singleton, 不在此处 stop (跨页面共享)
  })

  // 浏览器 Notification
  const browserEnabled = ref<boolean>(
    typeof window !== 'undefined' && window.localStorage?.getItem(BROWSER_NOTIFY_KEY) === '1',
  )
  const browserSupported = computed(() => typeof window !== 'undefined' && 'Notification' in window)

  const requestBrowserPermission = async (): Promise<NotificationPermission | 'unsupported'> => {
    if (!browserSupported.value) return 'unsupported'
    try {
      const perm = await Notification.requestPermission()
      const ok = perm === 'granted'
      browserEnabled.value = ok
      window.localStorage?.setItem(BROWSER_NOTIFY_KEY, ok ? '1' : '0')
      return perm
    } catch {
      return 'denied'
    }
  }

  const maybeBrowserNotify = (n: Notification) => {
    if (!browserEnabled.value) return
    if (document.visibilityState === 'visible') return
    try {
      const { title, body } = renderText(n)
      const note = new Notification(title || 'Notification', {
        body,
        icon: '/favicon.ico',
        tag: n.id,
      })
      note.onclick = () => {
        try {
          window.focus()
          if (n.link) window.location.href = n.link
        } catch {
          /* ignore */
        }
        note.close()
      }
      setTimeout(() => {
        try {
          note.close()
        } catch {
          /* ignore */
        }
      }, 8000)
    } catch {
      /* ignore */
    }
  }

  const { t } = useI18n()
  const renderText = (n: Notification) => {
    const kind = n.payload?.kind_key || n.kind
    const payload = n.payload || {}
    if (kind === 'stock_receipt' || kind === 'chat_message' || kind === 'order_status') {
      return { title: t('notif.' + kind + '.title', payload), body: t('notif.' + kind + '.body', payload) }
    }
    return { title: n.title, body: n.body }
  }

  return {
    list,
    unread,
    loading,
    browserEnabled,
    browserSupported,
    fetchList,
    fetchUnreadCount,
    markRead,
    markAllRead,
    ensureSubscribed,
    stop,
    requestBrowserPermission,
    renderText,
  }
}

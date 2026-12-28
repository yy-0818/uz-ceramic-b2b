import { computed, inject, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useMessaging } from '@/composables/chat/messaging'
import { useAuth } from '@/composables/useAuth'
import { useInventoryAccess } from '@/composables/useInventoryAccess'
import { deskKey } from '@/lib/desk'
import { useI18n } from '@/lib/i18n'
import { guideTopics, type GuideTopic } from '@/lib/guideTopics'
import { guideIntent, isPageGuide } from '@/lib/guideIntent'
import { guideLabels } from '@/lib/guideLabels'
import { allows } from '@/lib/staffPermissions'
import { financeQuestion } from '../../../supabase/functions/tileport-ai-chat/privacy'

// Only these local destinations can produce an action. Neither user text nor model output is a URL.
const paths = {
  catalog: '/catalog',
  favorites: '/catalog?hub=fav',
  recent: '/catalog?hub=recent',
  area: '/catalog?hub=area',
  showroom: '/showroom',
  inventory: '/inventory',
  reservations: '/inventory?tab=reserved',
  receipts: '/receipts',
  prices: '/prices',
  order: '/catalog',
  cart: '/checkout',
  orders: '/orders',
  purchase: '/purchase',
  sales: '/sales',
  notifications: '/notifications',
  settings: '/settings',
  password: '/settings?tab=password',
  children: '/settings?tab=children',
  language: '',
  workspace: '/workspace',
  products: '/admin/products',
  assign: '/admin/assign',
  accounts: '/admin/accounts',
  staff: '/settings/staff',
  permissions: '/settings/permissions',
  testCustomers: '/settings/test-customers',
} satisfies Record<GuideTopic, string>
const labels: Partial<Record<GuideTopic, string>> = {
  cart: 'nav.cart',
  reservations: 'child.reservations',
  password: 'child.password',
  children: 'child.title',
  language: 'interfaceText.language',
  staff: 'staff.title',
  permissions: 'staff.permissions',
  testCustomers: 'testCustomer.title',
}
const topics = Object.keys(paths) as GuideTopic[]
export type GuideEntry = { topic: GuideTopic; title: string; detail: string; name: string; to: string }
export type GuideIntent = NonNullable<ReturnType<typeof guideIntent>>

export function useAssistantGuide(visible: () => boolean) {
  const { locale, t } = useI18n()
  const copy = computed(() => guideLabels[locale.value])
  const { appUser, account, canManageStaff } = useAuth()
  const { guideRequest } = useMessaging()
  const desk = inject(deskKey)!
  const access = useInventoryAccess()
  const route = useRoute()
  const show = ref(false)
  const search = ref('')
  function open(query = '') {
    search.value = query
    show.value = true
  }
  watch(
    [guideRequest, visible],
    ([request, active]) => {
      if (request && active && route.name === 'chat') {
        open(request.term)
        guideRequest.value = undefined
      }
    },
    { immediate: true },
  )

  // The menu already applies staff grants, sales access and subaccount visibility.
  // Check independent inventory grants and non-menu destinations separately.
  const entries = computed(() => {
    const menu = new Map(desk.items.value.map((item) => [item.to, item]))
    const user = appUser.value
    const buyer = user?.role === 'customer' || user?.role === 'fin_customer'
    const list = new Map<GuideTopic, GuideEntry>()
    if (!user || !menu.has('/chat')) return list
    for (const topic of topics) {
      const to = paths[topic]
      const section = to.split('?')[0]
      const parent = section.startsWith('/settings/') ? '/settings' : topic === 'cart' ? '/catalog' : section
      if (topic !== 'language' && !menu.has(parent)) continue
      if (topic === 'favorites' && !buyer) continue
      if (topic === 'inventory' && !access.value?.inventory) continue
      if (topic === 'reservations' && !access.value?.reservations) continue
      if ((topic === 'order' || topic === 'cart') && !(buyer && allows(user, 'checkout'))) continue
      if (topic === 'children' && !(user.role === 'customer' && account.value && !account.value.parent_id)) continue
      if (topic === 'staff' && !(canManageStaff.value || (user.role === 'admin' && user.edit_staff))) continue
      if ((topic === 'permissions' || topic === 'testCustomers') && !canManageStaff.value) continue
      const [title, detail] = guideTopics[topic][locale.value]
      const name = to.startsWith('/catalog?hub=') ? title : labels[topic] ? t(labels[topic]) : menu.get(parent)!.name
      list.set(topic, { topic, title, detail, name, to })
    }
    return list
  })
  const popular = computed(() => {
    const first: GuideTopic[] =
      appUser.value?.role === 'admin'
        ? ['inventory', 'orders', 'accounts', 'assign', 'products', 'catalog']
        : ['order', 'orders', 'showroom', 'inventory']
    return first
      .concat(['workspace', 'password', 'language'])
      .filter((topic) => entries.value.has(topic))
      .slice(0, 3)
  })
  function identify(text: string): GuideIntent | undefined {
    if (!entries.value.size) return
    const intent = guideIntent(text)
    if (!intent) return
    // "Account settings" and "stock receipts" overlap the broad financial guard.
    // Only resolve unambiguous, static help here. The original guard still runs before any network call.
    if (financeQuestion(text)) {
      if (
        ![
          'password',
          'children',
          'settings',
          'accounts',
          'staff',
          'testCustomers',
          'receipts',
          'permissions',
          'reservations',
          'inventory',
        ].includes(intent)
      )
        return
      const rest = text.replace(/账号|账户|accounts?|поступлени[яей]|hisob(?:lar)?/gi, '')
      if (financeQuestion(rest)) return
    }
    if (intent === 'start' && isPageGuide(text)) {
      const current =
        route.path === '/inventory' && !access.value?.inventory
          ? 'reservations'
          : (topics.find((topic) => paths[topic] === route.fullPath) ??
            topics.find((topic) => paths[topic] === route.path))
      if (current && entries.value.has(current)) return current
    }
    return intent
  }
  function answer(intent: GuideIntent) {
    if (intent === 'start' || intent === 'unknown') return copy.value[intent]
    return (
      entries.value.get(intent)?.detail ??
      (intent === 'reservations' ? copy.value.noReservations : copy.value.unavailable)
    )
  }
  return { entries, popular, show, search, open, copy, identify, answer }
}

import type { AppUser } from '@/composables/useAuth'

export const labels = {
  products: 'nav.allProducts',
  images: 'staff.images',
  catalog: 'nav.catalog',
  inventory: 'inventory.title',
  receipts: 'share.daily',
  prices: 'accountPricing.table',
  checkout: 'nav.checkout',
  orders: 'nav.orders',
  finance: 'nav.finance',
  warehouse: 'orders.action.ship',
  assign: 'nav.assign',
  accounts: 'nav.accounts',
  chat: 'chat.workspace',
  notifications: 'notif.title',
} as const
export type Grant = keyof typeof labels
export const grants = Object.keys(labels) as Grant[]
export const clerk: Grant[] = ['products', 'catalog', 'inventory', 'prices', 'checkout', 'orders']
export const clerkScope: Grant[] = [...clerk, 'chat', 'notifications', 'receipts']
export const visitor: Grant[] = ['products', 'catalog', 'inventory']
type Profile = Pick<AppUser, 'role' | 'is_clerk' | 'staff_permissions' | 'is_super_admin'>
export function allows(user: Profile | null | undefined, key: Grant) {
  if (!user) return false
  if (user.is_clerk) return clerkScope.includes(key) && (user.staff_permissions ?? clerk).includes(key)
  if (user.role === 'guest') return visitor.includes(key) && (user.staff_permissions ?? visitor).includes(key)
  return user.role !== 'admin' || user.is_super_admin === true || (user.staff_permissions ?? grants).includes(key)
}
const paths: Record<string, Grant> = {
  '/guest/products': 'products',
  '/admin/products': 'products',
  '/admin/assign': 'assign',
  '/admin/accounts': 'accounts',
  '/catalog': 'catalog',
  '/showroom': 'catalog',
  '/inventory': 'inventory',
  '/receipts': 'receipts',
  '/prices': 'prices',
  '/orders': 'orders',
  '/finance': 'finance',
  '/checkout': 'checkout',
  '/chat': 'chat',
  '/notifications': 'notifications',
}
export function hasAssistantStock(user: Profile | null | undefined) {
  if (!user || !allows(user, 'chat')) return false
  if (user.role === 'admin') return !user.is_clerk && (allows(user, 'catalog') || allows(user, 'inventory'))
  return ['customer', 'fin_customer'].includes(user.role) && allows(user, 'catalog')
}
export function accessible(user: Profile, path: string) {
  path = path.toLowerCase()
  if (path === '/purchase')
    return (
      ['admin', 'customer', 'fin_customer'].includes(user.role) && allows(user, 'catalog') && allows(user, 'checkout')
    )
  if (path === '/sales') return ['customer', 'fin_customer'].includes(user.role)
  const entry = Object.entries(paths).find(([prefix]) => path === prefix || path.startsWith(prefix + '/'))
  return entry ? allows(user, entry[1]) : user.role !== 'guest'
}
export function permittedHome(user: Profile, home: string) {
  if (accessible(user, home)) return home
  return (
    (user.role === 'guest'
      ? ['/catalog', '/inventory']
      : Object.keys(paths).filter((p) => !['/guest/products', '/checkout'].includes(p))
    ).find((p) => accessible(user, p)) ?? '/settings'
  )
}

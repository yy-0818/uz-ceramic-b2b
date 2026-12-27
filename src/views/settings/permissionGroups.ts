import type { Grant } from '@/lib/staffPermissions'

export const groups: { title: string; keys: Grant[] }[] = [
  { title: 'staff.stockGroup', keys: ['products', 'images', 'catalog', 'inventory', 'receipts', 'prices'] },
  { title: 'staff.orderGroup', keys: ['checkout', 'orders', 'finance', 'warehouse'] },
  { title: 'staff.teamGroup', keys: ['assign', 'accounts', 'chat', 'notifications'] },
]

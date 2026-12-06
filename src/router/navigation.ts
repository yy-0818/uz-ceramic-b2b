import type { UserRole } from '@/types/database'

export function homeByRole(role?: UserRole | null): string {
  switch (role) {
    case 'admin':
      return '/admin/products'
    case 'checker':
      return '/audit'
    case 'finance':
      return '/finance'
    case 'warehouse':
      return '/warehouse'
    default:
      return '/catalog'
  }
}

/** Only accept an internal path after login, including its query and hash. */
export function loginRedirect(value: unknown): string {
  return typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\') &&
    !/^\/(login|forgot-password|reset-password)(?:[/?#]|$)/.test(value)
    ? value
    : '/'
}

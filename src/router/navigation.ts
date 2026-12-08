import type { UserRole } from '@/types/database'

export function homeByRole(role?: UserRole | null): string {
  switch (role) {
    case 'guest':
      return '/guest/products'
    case 'admin':
      return '/admin/products'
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

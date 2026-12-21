import { accessible } from './staffPermissions'
type User = Parameters<typeof accessible>[0] & { id: string }
export function homeOptions(user: User) {
  if (!['customer', 'fin_customer', 'admin'].includes(user.role)) return []
  return ['/workspace', '/catalog'].filter((path) => accessible(user, path))
}
export function loginHome(user: User) {
  try {
    const value = localStorage.getItem('tileport:home:' + user.id)
    if (value && homeOptions(user).includes(value)) return value
  } catch {
    /* Browser storage unavailable. */
  }
  return ''
}
export function saveLoginHome(user: User, path: string) {
  if (path && !homeOptions(user).includes(path)) return false
  try {
    if (path) localStorage.setItem('tileport:home:' + user.id, path)
    else localStorage.removeItem('tileport:home:' + user.id)
    return true
  } catch {
    return false
  }
}

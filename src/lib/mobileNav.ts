import { ref } from 'vue'
const revision = ref(0)
export function mobilePaths(id: string, fallback: string[], available: string[]) {
  void revision.value
  let paths = fallback
  try {
    const stored = JSON.parse(localStorage.getItem('tileport:nav:' + id) ?? 'null')
    if (Array.isArray(stored)) paths = stored
  } catch {
    /* use defaults */
  }
  return [...new Set(paths)].filter((p) => p !== '/workspace' && available.includes(p)).slice(0, 3)
}
export function saveMobilePaths(id: string, paths?: string[]) {
  if (paths) localStorage.setItem('tileport:nav:' + id, JSON.stringify(paths))
  else localStorage.removeItem('tileport:nav:' + id)
  revision.value++
}

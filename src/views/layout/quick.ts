import { provide, inject, ref, watch, type InjectionKey, type Ref } from 'vue'
import { useAuth } from '@/composables/useAuth'
const key: InjectionKey<Map<string, Ref<string>>> = Symbol('pageFields')
// Keep working filters in this authenticated layout only, never in URLs or shared storage.
export function provideFields() {
  const fields = new Map<string, Ref<string>>()
  const { appUser, account } = useAuth()
  watch(
    [() => appUser.value?.id, () => appUser.value?.role, () => account.value?.id, () => account.value?.parent_id],
    () => {
      for (const field of fields.values()) field.value = ''
    },
    { flush: 'sync' },
  )
  provide(key, fields)
}
export function useField(path: string) {
  const fields = inject(key, null)
  const field = fields?.get(path) || ref('')
  fields?.set(path, field)
  return field
}

import { computed, inject, provide, ref, watch, type ComputedRef, type InjectionKey } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { supabase } from '@/lib/supabase'
const key: InjectionKey<ComputedRef<boolean>> = Symbol('salesAccess')
export function provideSales() {
  const { appUser, account } = useAuth(),
    granted = ref(false)
  watch(
    () => [appUser.value?.id, account.value?.id, account.value?.parent_id, appUser.value?.role],
    async (_, __, cleanup) => {
      let stale = false
      cleanup(() => (stale = true))
      granted.value = false
      if (!account.value?.parent_id || !['customer', 'fin_customer'].includes(appUser.value?.role || '')) return
      try {
        const { data, error } = await (supabase as any).rpc('trade_book', { k: 'sell', op: 'access', arg: {} })
        if (!stale && !error && data === true) granted.value = true
      } catch {
        /* fail closed */
      }
    },
    { immediate: true, flush: 'sync' },
  )
  const sales = computed(
    () =>
      !!account.value &&
      ['customer', 'fin_customer'].includes(appUser.value?.role || '') &&
      (!account.value.parent_id || granted.value),
  )
  provide(key, sales)
  return sales
}
export const useSales = () =>
  inject(
    key,
    computed(() => false),
  )

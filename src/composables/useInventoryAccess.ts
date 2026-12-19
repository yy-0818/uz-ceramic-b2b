import { computed, inject, provide, shallowRef, watch, type InjectionKey, type ComputedRef } from 'vue'
import { useRoute } from 'vue-router'
import { useAuth } from './useAuth'
import { supabase } from '@/lib/supabase'

type Access = { inventory: boolean; reservations: boolean }
const accessKey: InjectionKey<ComputedRef<Access | null>> = Symbol('inventory-access')
export function provideInventoryAccess() {
  const { account, appUser, isAdmin } = useAuth()
  const route = useRoute()
  const child = shallowRef<Access | null>(null)
  watch(
    [() => account.value?.id, () => account.value?.parent_id, () => appUser.value?.id, () => route.name],
    async (_, __, onCleanup) => {
      child.value = null
      const id = account.value?.id,
        parent = account.value?.parent_id
      if (!parent || !id) return
      let stale = false
      onCleanup(() => {
        stale = true
      })
      let data: unknown
      try {
        const result = await supabase.rpc('child_inventory_access' as never)
        if (!result.error) data = result.data
      } catch {
        // Fail closed on a missing session or network failure.
      }
      if (stale) return
      const grant = data as (Access & { child: string; parent: string }) | null
      child.value =
        grant?.child === id && grant.parent === parent
          ? { inventory: grant.inventory === true, reservations: grant.reservations === true }
          : { inventory: false, reservations: false }
    },
    { immediate: true, flush: 'sync' },
  )
  const access = computed(() =>
    appUser.value?.role === 'guest'
      ? { inventory: true, reservations: false }
      : isAdmin.value || (account.value && !account.value.parent_id)
        ? { inventory: true, reservations: true }
        : child.value,
  )
  provide(accessKey, access)
  return access
}
export function useInventoryAccess() {
  return inject(accessKey)!
}

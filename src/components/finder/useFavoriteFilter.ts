import { computed, ref, watch } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { useProducts } from '@/composables/useProducts'
import { supabase } from '@/lib/supabase'
import { allows } from '@/lib/staffPermissions'
export function useFavoriteFilter() {
  const { appUser } = useAuth(),
    { fetchCatalogSummary } = useProducts()
  const allowed = computed(
    () => allows(appUser.value, 'catalog') && ['customer', 'fin_customer'].includes(appUser.value?.role || ''),
  )
  const only = ref(false),
    models = ref(new Set<string>()),
    error = ref(false)
  let version = 0
  watch(
    [allowed, () => appUser.value?.id, () => appUser.value?.account_id],
    () => {
      version++
      only.value = false
      models.value.clear()
      error.value = false
    },
    { flush: 'sync' },
  )
  async function toggle() {
    const token = ++version
    if (!allowed.value || !appUser.value) return
    only.value = !only.value
    models.value.clear()
    error.value = false
    if (!only.value) return
    try {
      const [marks, list] = await Promise.all([
        (supabase as any)
          .from('customer_bookmarks')
          .select('product_id')
          .eq('user_id', appUser.value.id)
          .eq('grade', 0),
        fetchCatalogSummary(),
      ])
      if (marks.error) throw marks.error
      const ids = new Set(marks.data.map((m: { product_id: string }) => m.product_id))
      if (token === version) models.value = new Set(list.filter((p) => ids.has(p.product_id)).map((p) => p.model))
    } catch {
      if (token === version) error.value = true
    }
  }
  return { allowed, only, models, error, toggle }
}

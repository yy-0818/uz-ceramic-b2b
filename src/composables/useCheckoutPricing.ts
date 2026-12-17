import { ref, watch, onScopeDispose, type Ref } from 'vue'
import { invokeCustomerService } from '@/lib/customerDirectory'
import type { PricingQuote } from '@/lib/orderPricing'

export function useCheckoutPricing(input: Ref<Record<string, unknown> | null>) {
  const quote = ref<PricingQuote | null>(null)
  const loading = ref(false)
  const error = ref(false)
  const scopeDenied = ref(false)
  const rateFailed = ref(false)
  let revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const refresh = async () => {
    const version = ++revision
    quote.value = null
    error.value = false
    scopeDenied.value = false
    rateFailed.value = false
    if (!input.value) {
      loading.value = false
      return
    }
    loading.value = true
    try {
      const result = await invokeCustomerService<{ quote: PricingQuote }>({ ...input.value, action: 'quote' })
      if (version === revision) quote.value = result.quote
    } catch (cause) {
      if (version === revision) {
        scopeDenied.value = cause instanceof Error && cause.message === 'STOCK_SCOPE_DENIED'
        error.value = !scopeDenied.value
        rateFailed.value = cause instanceof Error && cause.message === 'SALES_RATE_UNAVAILABLE'
      }
    } finally {
      if (version === revision) loading.value = false
    }
  }
  watch(
    input,
    () => {
      revision++
      quote.value = null
      error.value = false
      scopeDenied.value = false
      rateFailed.value = false
      loading.value = !!input.value
      clearTimeout(timer)
      if (input.value) timer = setTimeout(refresh, 200)
    },
    { immediate: true, deep: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    revision++
    clearTimeout(timer)
  })
  return { quote, scopeDenied, loading, error, rateFailed, refresh }
}

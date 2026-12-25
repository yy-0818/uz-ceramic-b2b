<script setup lang="ts">
import { ref, watch } from 'vue'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/composables/useAuth'
import { useTradeWords } from './words'
const props = defineProps<{ kind: 'buy' | 'sell' }>()
const w = useTradeWords(),
  { appUser, account } = useAuth()
const counts = ref<{ active: number; feedback: number }>()
watch(
  () => [appUser.value?.id, account.value?.id, account.value?.parent_id, props.kind],
  async (_, __, cleanup) => {
    let stale = false
    cleanup(() => {
      stale = true
    })
    counts.value = undefined
    try {
      const { data, error } = await (supabase as any).rpc('trade_book', { k: props.kind, op: 'summary', arg: {} })
      if (!stale && !error) counts.value = data
    } catch {
      /* Navigation remains available offline. */
    }
  },
  { immediate: true },
)
</script>
<template>
  <RouterLink :to="kind === 'buy' ? '/purchase' : '/sales'">{{ w(kind) }} {{ counts?.active || '' }} ›</RouterLink>
  <RouterLink v-if="kind === 'sell' && counts?.feedback" to="/sales?tool=link">
    {{ w('feedback') }} · {{ counts.feedback }} ›
  </RouterLink>
</template>

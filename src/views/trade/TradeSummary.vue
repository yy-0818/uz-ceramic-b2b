<script setup lang="ts">
import { onDeskRefresh } from '@/composables/useDeskRefresh'
import { ref, watch, onScopeDispose } from 'vue'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/composables/useAuth'
import { useTradeWords } from './words'
const props = defineProps<{ kind: 'buy' | 'sell' }>()
const w = useTradeWords(),
  { appUser, account } = useAuth()
const counts = ref<{ active: number; feedback: number }>()
let revision = 0
async function read() {
  const id = ++revision
  try {
    const { data, error } = await (supabase as any).rpc('trade_book', { k: props.kind, op: 'summary', arg: {} })
    if (id !== revision || error) return false
    counts.value = data
    return true
  } catch {
    return false
  }
}
onScopeDispose(() => revision++)
onDeskRefresh(read, { panel: props.kind, ready: () => !!counts.value })
watch(
  () => [appUser.value?.id, account.value?.id, account.value?.parent_id, props.kind],
  () => {
    counts.value = undefined
    void read()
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

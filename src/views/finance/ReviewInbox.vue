<script setup lang="ts">
import { onDeskRefresh } from '@/composables/useDeskRefresh'
import { ref, onMounted } from 'vue'
import { invokeCustomerService } from '@/lib/customerDirectory'
import { useReviewLabels } from '@/lib/reviewLabels'
const props = defineProps<{ path: string }>()
const l = useReviewLabels()
const ids = ref<number[]>([])
async function readInbox() {
  try {
    const r = await invokeCustomerService<{ pending: number[] }>({ action: 'statement', review: { op: 'inbox' } })
    if (Array.isArray(r.pending)) ids.value = r.pending
    return true
  } catch {
    // An unavailable optional inbox should only fail a pull when visible.
    return !ids.value.length
  }
}
onMounted(readInbox)
onDeskRefresh(readInbox, { panel: 'reviewInbox' })
</script>
<template>
  <div v-if="ids.length" class="flex flex-wrap items-center gap-2 bg-card border rounded-xl px-3 py-2 text-sm">
    <b>{{ l('cases') }}</b>
    <RouterLink
      v-for="id in ids"
      :key="id"
      class="rounded-lg bg-accent text-primary px-3 py-2"
      :to="{ path: props.path, query: { review: id } }"
    >
      #{{ id }} ↗
    </RouterLink>
  </div>
</template>

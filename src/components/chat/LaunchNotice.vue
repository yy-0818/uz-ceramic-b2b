<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'
import { aiCampaign, aiLaunchText } from '@/lib/aiLaunch'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'

const { locale, t } = useI18n()
const notice = computed(() => aiLaunchText(locale.value, false))
const id = ref('')
onMounted(async () => {
  const { data } = await supabase.rpc('rpc_notifications_list' as never, { p_limit: 50, p_only_unread: true } as never)
  const rows = data as unknown as { id: string; kind: string; payload?: { campaign?: string } }[] | null
  id.value = rows?.find((row) => row.kind === 'system' && row.payload?.campaign === aiCampaign)?.id ?? ''
})
async function dismiss() {
  const current = id.value
  id.value = ''
  await supabase.rpc('rpc_notifications_mark_read' as never, { p_id: current } as never)
}
</script>
<template>
  <Teleport to="body">
    <aside
      v-if="id"
      role="status"
      class="fixed top-16 right-3 left-3 sm:left-auto sm:w-96 z-40 rounded-xl border bg-background p-4 pr-12 text-sm shadow-lg"
    >
      <strong>{{ notice.title }}</strong>
      <p class="mt-1">{{ notice.body }}</p>
      <button class="absolute top-0 right-0 p-3" :aria-label="t('common.close')" @click="dismiss">
        <X class="size-5" />
      </button>
    </aside>
  </Teleport>
</template>

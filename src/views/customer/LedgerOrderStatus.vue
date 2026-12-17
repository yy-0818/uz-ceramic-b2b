<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { accountRpc } from '@/lib/accountRpc'
import { useI18n } from '@/lib/i18n'
import { confirmAction } from '@/composables/useFeedback'
import Button from '@/components/ui/Button.vue'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ phase: [value: string | null, cancel: boolean]; prices: [] }>()
const { t } = useI18n()
const status = ref<Awaited<ReturnType<typeof accountRpc<'ledger_order_status'>>>>()
const busy = ref(false)
const failed = ref(false)
let timer: number
let disposed = false

async function refresh(push = false) {
  if (disposed || busy.value) return
  busy.value = true
  try {
    status.value = await accountRpc('ledger_order_status', { p_id: props.id, p_push: push })
    if (!disposed) {
      emit('phase', status.value?.phase ?? null, status.value?.can_cancel ?? !status.value)
      if (status.value?.phase === 'converted' && status.value.manual && status.value.price_pending === false)
        emit('prices')
    }
    failed.value = false
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
async function send() {
  if (await confirmAction({ title: t('dispatch.send') })) await refresh(true)
}
onMounted(() => {
  void refresh()
  timer = window.setInterval(() => {
    if (
      !document.hidden &&
      (status.value?.price_pending || !['converted', 'cancelled'].includes(status.value?.phase ?? ''))
    )
      void refresh()
  }, 15000)
})
onUnmounted(() => {
  disposed = true
  window.clearInterval(timer)
})
</script>
<template>
  <div v-if="status || failed" class="flex flex-wrap items-center gap-2 border-b px-5 py-3 text-sm" role="status">
    <template v-if="status">
      <strong>{{ t('bridge.title') }} · {{ t('dispatch.' + status.phase) }} {{ status.number }}</strong>
      <span v-if="status.manual" class="text-muted-foreground">
        {{
          t(
            status.phase === 'converted'
              ? status.price_pending
                ? 'dispatch.syncing'
                : 'dispatch.final'
              : 'dispatch.manual',
          )
        }}
      </span>
      <span v-if="status.error">{{ status.error }}</span>
      <Button v-if="status.allowed" variant="outline" :disabled="busy" @click="send">{{ t('dispatch.send') }}</Button>
    </template>
    <span v-if="failed" class="text-destructive">{{ t('dispatch.problem') }}</span>
  </div>
</template>

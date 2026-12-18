<script setup lang="ts">
import NotificationPreferences from './NotificationPreferences.vue'
import { ref } from 'vue'
import { Bell } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'
import { useNotifications } from '@/composables/useNotifications'
import { testPush } from '@/lib/webPush'
const { t } = useI18n()
const { pushSupported, pushEnabled, pushBusy, pushError, togglePush } = useNotifications()
const testing = ref(false)
const result = ref('')
function toggle() {
  result.value = ''
  togglePush()
}
async function check() {
  testing.value = true
  try {
    result.value = (await testPush()) ? 'pushQueued' : 'pushWait'
  } catch {
    result.value = 'pushError'
  } finally {
    testing.value = false
  }
}
</script>
<template>
  <section class="rounded-xl border bg-card p-4 text-sm space-y-3 mb-4">
    <h2 class="font-semibold flex items-center gap-2">
      <Bell class="size-4 text-primary" />
      {{ t('notif.pushTitle') }}
    </h2>
    <p class="text-muted-foreground">{{ t(pushSupported ? 'notif.pushHint' : 'notif.pushUnsupported') }}</p>
    <div v-if="pushSupported" class="flex flex-wrap gap-2">
      <Button
        :variant="pushEnabled ? 'outline' : 'default'"
        :disabled="pushBusy || testing"
        :aria-pressed="pushEnabled"
        @click="toggle"
      >
        {{ t(pushEnabled ? 'notif.browserOn' : 'notif.browserOff') }}
      </Button>
      <Button v-if="pushEnabled" :disabled="testing || pushBusy" @click="check">{{ t('notif.pushTest') }}</Button>
    </div>
    <p v-if="pushError" role="alert" class="text-destructive">{{ t('notif.pushError') }}</p>
    <p v-else-if="result && pushEnabled" role="status">{{ t('notif.' + result) }}</p>
    <NotificationPreferences />
  </section>
</template>

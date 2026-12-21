<script setup lang="ts">
import NotificationPreferences from './NotificationPreferences.vue'
import { ref } from 'vue'
import { Bell, ChevronDown, Settings2 } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'
import { useNotifications } from '@/composables/useNotifications'
import { testPush } from '@/lib/webPush'
const { t } = useI18n()
const { pushSupported, pushEnabled, pushBusy, pushError, togglePush } = useNotifications()
const expanded = ref(false)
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
  <section class="rounded-2xl border bg-card text-sm min-w-0">
    <button
      type="button"
      class="flex w-full min-h-12 items-center gap-2 px-3 text-left md:hidden"
      :aria-expanded="expanded"
      aria-controls="push-options"
      @click="expanded = !expanded"
    >
      <Settings2 class="size-4 text-primary" />
      <span class="flex-1 font-semibold">{{ t('notif.manage') }}</span>
      <ChevronDown class="size-4" :class="expanded && 'rotate-180'" />
    </button>
    <div id="push-options" class="space-y-3 p-3 md:p-4 [overflow-wrap:anywhere]" :class="!expanded && 'max-md:hidden'">
      <h2 class="font-semibold flex items-center gap-2">
        <Bell class="size-4 text-primary" />
        {{ t('notif.pushTitle') }}
      </h2>
      <p v-if="!pushSupported" class="text-xs text-muted-foreground">{{ t('notif.pushUnsupported') }}</p>
      <div v-if="pushSupported" class="flex flex-wrap gap-2">
        <Button
          class="min-h-11 h-auto whitespace-normal w-full"
          :variant="pushEnabled ? 'outline' : 'default'"
          :disabled="pushBusy || testing"
          :aria-pressed="pushEnabled"
          @click="toggle"
        >
          {{ t(pushEnabled ? 'notif.browserOn' : 'notif.browserOff') }}
        </Button>
        <Button
          class="h-auto min-h-11 whitespace-normal w-full"
          variant="outline"
          v-if="pushEnabled"
          :disabled="testing || pushBusy"
          @click="check"
        >
          {{ t('notif.pushTest') }}
        </Button>
      </div>
      <p v-if="pushError" role="alert" class="text-destructive">{{ t('notif.pushError') }}</p>
      <p v-else-if="result && pushEnabled" role="status">{{ t('notif.' + result) }}</p>
      <NotificationPreferences />
    </div>
  </section>
</template>

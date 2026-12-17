<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { BellRing, Share, SquarePlus, Smartphone } from 'lucide-vue-next'
import Dialog from '@/components/ui/Dialog.vue'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'
import { configurePush, pushBusy, pushEnabled, pushSupported, consumePushLogin } from '@/lib/webPush'

const props = defineProps<{ owner: string }>()
const { t, locale } = useI18n()
const open = ref(false)
const failed = ref(false)
const ios =
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const standalone =
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true
const install = ios && !standalone
const steps = [Share, SquarePlus, Smartphone]
onMounted(() => {
  const login = consumePushLogin(props.owner)
  if (!login && !(ios && standalone)) return
  if (pushEnabled.value || (!install && !pushSupported)) return
  if (!install && Notification.permission === 'denied') return
  const key = 'zp.push.guide.' + (install ? 'install.' : 'enable.') + props.owner
  try {
    if (localStorage.getItem(key) || localStorage.getItem('zp.push.owner') === props.owner) return
    localStorage.setItem(key, '1')
  } catch {
    return
  }
  open.value = true
})
watch(pushEnabled, (enabled) => {
  if (enabled) open.value = false
})
async function enable() {
  if (pushBusy.value || pushEnabled.value) return
  await configurePush(props.owner, locale.value, true)
  failed.value = !pushEnabled.value
}
</script>
<template>
  <Dialog
    v-model:open="open"
    :busy="pushBusy"
    size="sm"
    :title="t(install ? 'notif.installTitle' : 'notif.pushTitle')"
    :description="t('notif.pushHint')"
  >
    <ol v-if="install" class="space-y-4">
      <li v-for="(icon, index) in steps" :key="index" class="flex items-center gap-3 text-sm">
        <span class="rounded-xl bg-primary/10 p-2 text-primary"><component :is="icon" class="size-5" /></span>
        <span>{{ t('notif.installStep' + (index + 1)) }}</span>
      </li>
    </ol>
    <div v-else class="flex gap-3 rounded-xl bg-primary/5 p-3 text-sm">
      <BellRing class="size-5 shrink-0 text-primary" />
      <p>{{ t('notif.pushConsent') }}</p>
    </div>
    <p v-if="failed" role="alert" class="mt-3 text-sm text-destructive">{{ t('notif.pushError') }}</p>
    <template #footer>
      <div class="flex flex-col gap-2">
        <Button v-if="!install" :disabled="pushBusy" @click="enable">{{ t('notif.browserOff') }}</Button>
        <Button :variant="install ? 'default' : 'ghost'" :disabled="pushBusy" @click="open = false">
          {{ t(install ? 'notif.gotIt' : 'notif.notNow') }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>

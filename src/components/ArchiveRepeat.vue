<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuth } from '@/composables/useAuth'
import { accessible } from '@/lib/staffPermissions'
import { stage, draftLines } from '@/lib/purchaseArchive'
import { useArchiveWords } from '@/lib/archiveWords'
import type { Entry } from '@/lib/financeHistory'
const props = defineProps<{ row: Entry }>()
const { appUser } = useAuth(),
  router = useRouter(),
  w = useArchiveWords(),
  busy = ref(false)
const valid = computed(() => draftLines(props.row).length > 0)
async function buy() {
  const u = appUser.value
  if (!u || busy.value) return
  const token = stage(JSON.stringify([u.id, u.account_id, u.role]), props.row)
  if (!token) return
  busy.value = true
  try {
    await router.push({ path: '/purchase', query: { repeat: token } })
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div
    v-if="row.kind === 'sale' && appUser && accessible(appUser, '/purchase') && accessible(appUser, '/orders')"
    class="flex flex-wrap items-center gap-2 mt-2"
  >
    <button
      type="button"
      v-if="valid"
      :disabled="busy"
      @click="buy"
      class="rounded-lg min-h-11 bg-primary text-primary-foreground px-3 font-semibold"
    >
      {{ w('again') }}
    </button>
    <small class="text-muted-foreground">{{ w(valid ? 'draft' : 'invalid') }}</small>
  </div>
</template>

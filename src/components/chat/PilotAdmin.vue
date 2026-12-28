<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '@/lib/i18n'
import { pilotAccess } from '@/lib/pilotAccess'
import { assistantLabels, labels } from '@/lib/pilotLabels'
const { locale } = useI18n()
const l = computed(() => labels[locale.value])
const state = ref<Awaited<ReturnType<typeof pilotAccess>>>({})
const replies = ref<Record<string, string>>({})
const busy = ref(false),
  failed = ref(false)
async function run(action = 'status', id?: string) {
  if (busy.value) return
  busy.value = true
  try {
    state.value = await pilotAccess(action, action === 'reply' && id ? replies.value[id] : '', id)
    if (id && action === 'reply') replies.value[id] = ''
    failed.value = false
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
void run()
</script>
<template>
  <details
    v-if="state.pilots?.length || failed"
    class="max-h-[38%] overflow-y-auto text-xs border-t px-4 py-3"
    @toggle="run()"
  >
    <summary class="cursor-pointer text-muted-foreground font-medium">
      {{ assistantLabels[locale].management }}
      <span
        v-if="state.pilots?.some((p) => p.question)"
        class="ml-2 rounded-full bg-primary px-2 text-primary-foreground"
      >
        {{ state.pilots.filter((p) => p.question).length }}
      </span>
    </summary>
    <button :disabled="busy" class="py-2" @click="run()">
      ↻ {{ l.budget }} · ${{ Number(state.spent || 0).toFixed(5) }} · {{ state.calls }}
    </button>
    <p v-if="failed" role="alert">{{ l.failed }}</p>
    <div v-for="p in state.pilots" :key="p.id" class="border-t pt-2 space-y-2">
      <strong>{{ p.name }}</strong>
      <button :disabled="busy" class="text-primary ml-3" @click="run(p.enabled ? 'disable' : 'enable', p.id)">
        {{ p.enabled ? l.disable : l.enable }}
      </button>
      <template v-if="p.question">
        <p class="break-all max-h-24 overflow-auto">{{ p.question }}</p>
        <input v-model="replies[p.id]" maxlength="1000" class="border rounded p-2 w-full" :placeholder="l.reply" />
        <button :disabled="busy || !replies[p.id]?.trim()" @click="run('reply', p.id)">{{ l.send }}</button>
      </template>
    </div>
  </details>
</template>

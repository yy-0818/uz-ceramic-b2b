<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { supabase } from '@/lib/supabase'
import Offer from './Offer.vue'
import type { Snapshot } from './model'
import { words, useTradeWords } from './words'
const local = useTradeWords(),
  data = ref<Snapshot>(),
  locked = ref(false),
  code = ref(''),
  error = ref(false),
  busy = ref(false),
  sent = ref(false)
const w = computed(() => (data.value ? words(data.value.language) : local))
const t = location.hash.slice(1)
async function open(reply: string | null = null) {
  if (busy.value) return
  busy.value = true
  error.value = false
  try {
    const result = await (supabase as any).rpc('trade_view', { t, code: code.value.trim() || null, reply })
    if (result.error || !result.data) throw Error()
    locked.value = !!result.data.locked
    if (!locked.value) data.value = result.data
    if (reply) sent.value = true
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}
onMounted(() => open())
</script>
<template>
  <main class="mx-auto max-w-2xl px-3 py-4 sm:py-8">
    <Offer v-if="data" :data="data" />
    <form v-if="locked" class="bg-card rounded-2xl p-6 flex flex-col gap-4" @submit.prevent="open()">
      <label>
        {{ w('pin') }}
        <input class="block bg-background border p-3 rounded-xl w-full" v-model="code" required />
      </label>
      <button class="bg-primary text-primary-foreground rounded-xl p-3">{{ w('send') }}</button>
    </form>
    <p v-if="error || busy || sent" role="status" class="p-4 text-center">
      {{ w(error ? (data ? 'error' : 'expired') : busy ? 'loading' : 'thanks') }}
    </p>
    <div
      v-if="data && !sent"
      class="sticky bottom-0 grid grid-cols-2 mt-2 gap-2 bg-background/95 backdrop-blur py-3"
      style="padding-bottom: calc(12px + env(safe-area-inset-bottom))"
    >
      <button class="rounded-xl p-3 border bg-card hover:bg-muted" @click="open('change')">{{ w('change') }}</button>
      <button class="rounded-xl p-3 bg-primary text-primary-foreground" @click="open('interest')">
        {{ w('interest') }}
      </button>
    </div>
  </main>
</template>

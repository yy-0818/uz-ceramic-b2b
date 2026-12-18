<script setup lang="ts">
import { ref, watch } from 'vue'
import { SlidersHorizontal, Check, Loader2 } from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Notification } from '@/composables/useNotifications'
const { t } = useI18n()
const { appUser } = useAuth()
type Kind = Notification['kind']
const categories: Kind[] = ['chat_message', 'stock_receipt', 'order_status', 'system']
const muted = ref<Kind[]>([])
const ready = ref(false),
  failed = ref(false),
  busy = ref<string>('')
let sequence = 0
let retryKind: Kind | undefined
async function sync(kind?: Kind) {
  retryKind = kind
  const id = ++sequence
  failed.value = false
  busy.value = kind ?? 'load'
  try {
    const { data, error } = await (supabase as SupabaseClient).rpc(
      'notification_preferences',
      kind ? { category_: kind, enabled_: muted.value.includes(kind) } : {},
    )
    if (id !== sequence) return
    if (error || !Array.isArray(data)) throw error
    muted.value = data
    ready.value = true
  } catch {
    if (id === sequence) failed.value = true
  } finally {
    if (id === sequence) busy.value = ''
  }
}
watch(
  () => appUser.value?.id,
  (owner) => {
    sequence++
    ready.value = false
    muted.value = []
    failed.value = false
    busy.value = ''
    if (owner) void sync()
  },
  { immediate: true },
)
</script>
<template>
  <section class="border-t pt-3 space-y-2">
    <h3 class="flex items-center gap-2 font-semibold">
      <SlidersHorizontal class="size-4 text-primary" />
      {{ t('notif.preferences') }}
      <span v-if="ready" class="ml-auto text-xs text-muted-foreground tabular-nums">
        {{ categories.filter((k) => !muted.includes(k)).length }} / {{ categories.length }}
      </span>
      <Loader2 v-if="busy === 'load'" class="size-4 animate-spin" />
    </h3>
    <p class="text-xs leading-relaxed text-muted-foreground">{{ t('notif.preferencesHint') }}</p>
    <div v-if="ready" class="grid gap-2 sm:grid-cols-2 md:grid-cols-1">
      <button
        v-for="kind in categories"
        :key="kind"
        type="button"
        role="switch"
        :aria-checked="!muted.includes(kind)"
        :disabled="!!busy"
        class="flex items-center justify-between gap-2 rounded-xl border py-2.5 px-3 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
        @click="sync(kind)"
      >
        {{
          t(
            kind === 'chat_message'
              ? 'notif.messagesCategory'
              : kind === 'order_status'
                ? 'notif.ordersCategory'
                : 'notif.kind.' + kind,
          )
        }}
        <span
          class="flex shrink-0 w-10 rounded-full p-0.5 transition-colors"
          :class="muted.includes(kind) ? 'bg-muted-foreground/50' : 'bg-primary'"
        >
          <span
            class="grid place-items-center size-5 rounded-full bg-card text-primary transition-transform"
            :class="{ 'translate-x-4': !muted.includes(kind) }"
          >
            <Loader2 v-if="busy === kind" class="size-3 animate-spin" />
            <Check v-else-if="!muted.includes(kind)" class="size-3.5" />
          </span>
        </span>
      </button>
    </div>
    <p v-if="failed" role="alert" class="text-destructive">
      {{ t('notif.preferenceError') }}
      <button class="underline" @click="sync(retryKind)">{{ t('chat.retry') }}</button>
    </p>
  </section>
</template>

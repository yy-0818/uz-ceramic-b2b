<script setup lang="ts">
import { ref } from 'vue'
import { supabase } from '@/lib/supabase'
import { useWords } from './tools'
import { useI18n } from '@/lib/i18n'
import type { ProductWithColors } from '@/types/product'
import CustomerBookmarks from '@/views/CustomerBookmarks.vue'
const props = defineProps<{ uid: string; products: ProductWithColors[] }>()
const w = useWords(),
  { t } = useI18n()
const opened = ref(false)
const panel = ref<HTMLDialogElement>(),
  id = ref(''),
  grade = ref(1),
  threshold = ref(100),
  shade = ref(''),
  repeat = ref(false),
  same = ref(true),
  busy = ref(false),
  failed = ref(false)
type Rule = {
  id: string
  product_id: string
  grade: number
  shade: string
  min_boxes: number
  single_shade: boolean
  recurring: boolean
}
const rules = ref<Rule[]>([])
const table = () => (supabase as any).from('product_thresholds')
async function update(action = '') {
  if (busy.value) return
  busy.value = true
  failed.value = false
  try {
    if (action) {
      const { error } =
        action === 'save'
          ? await table().insert({
              user_id: props.uid,
              product_id: id.value,
              grade: grade.value,
              shade: shade.value.trim(),
              single_shade: !!shade.value.trim() || same.value,
              recurring: repeat.value,
              min_boxes: threshold.value,
            })
          : await table().delete().eq('id', action).eq('user_id', props.uid)
      if (error) throw error
    }
    const { data, error } = await table().select('*').eq('user_id', props.uid)
    if (error) throw error
    rules.value = data || []
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <button
    @click="
      () => {
        opened = true
        panel?.showModal()
        update()
      }
    "
    class="px-2 py-2 text-sm font-medium text-primary"
  >
    {{ w('rules') }} ›
  </button>
  <dialog
    ref="panel"
    @close="opened = false"
    aria-labelledby="threshold-title"
    class="overscroll-contain shadow-xl m-auto max-h-[86dvh] w-[min(92vw,30rem)] bg-card text-foreground rounded-2xl p-4 backdrop:bg-black/40"
  >
    <div class="flex justify-between items-center">
      <strong id="threshold-title">{{ w('rules') }}</strong>
      <button class="size-10 rounded-full hover:bg-muted text-xl" :aria-label="w('exit')" @click="panel?.close()">
        ×
      </button>
    </div>
    <form class="grid gap-3 py-3 border-y text-sm" @submit.prevent="update('save')">
      <select :aria-label="t('nav.catalog')" v-model="id" required>
        <option value="">{{ t('nav.catalog') }}</option>
        <option v-for="p in products" :key="p.product_id" :value="p.product_id">{{ p.model }}</option>
      </select>
      <div class="flex gap-2">
        <select :aria-label="t('share.grade')" v-model="grade">
          <option :value="1">L1</option>
          <option :value="2">L2</option>
        </select>
        <input class="grow min-w-0" :aria-label="w('shade')" v-model="shade" maxlength="16" :placeholder="w('shade')" />
      </div>
      <label>
        {{ w('threshold') }}
        <input v-model.number="threshold" required type="number" min="1" max="10000000" />
      </label>
      <label v-if="!shade.trim()">
        <input v-model="same" type="checkbox" />
        {{ w('same') }}
      </label>
      <label>
        <input v-model="repeat" type="checkbox" />
        {{ w('repeat') }}
      </label>
      <button class="bg-primary text-primary-foreground rounded-xl p-3" :disabled="busy">{{ w('save') }}</button>
    </form>
    <p role="alert" v-if="failed" class="text-destructive">{{ w('fail') }}</p>
    <div class="border-b py-3 text-sm flex gap-2 items-center" v-for="r in rules" :key="r.id">
      <span class="grow">
        {{ products.find((p) => p.product_id === r.product_id)?.model || '—' }} · L{{ r.grade }} {{ r.shade }} ≥
        {{ r.min_boxes }} · {{ r.single_shade ? w('same') : w('total') }} {{ r.recurring ? '↻' : '' }}
      </span>
      <button :disabled="busy" @click="update(r.id)">{{ t('common.delete') }}</button>
    </div>
    <CustomerBookmarks v-if="opened" :user="uid" embedded />
  </dialog>
</template>
<style scoped>
select,
input:not([type='checkbox']) {
  @apply rounded-xl border bg-background p-2 max-w-full min-w-0 min-h-11 text-base sm:text-sm;
}
label {
  @apply flex items-center gap-2 min-h-10 cursor-pointer;
}
input[type='checkbox'] {
  @apply size-5 accent-primary;
}
input[type='number'] {
  @apply w-28 ml-auto tabular-nums;
}
button:disabled {
  @apply opacity-50;
}
button:not([type='submit']) {
  min-height: 40px;
}
select {
  appearance: none;
  height: 2.75rem;
  padding-right: 1.65rem !important;
  background-image:
    linear-gradient(45deg, transparent 50%, currentColor 50%),
    linear-gradient(135deg, currentColor 50%, transparent 50%);
  background-position:
    calc(100% - 14px) 50%,
    calc(100% - 10px) 50%;
  background-size: 4px 4px;
  background-repeat: no-repeat;
}
</style>

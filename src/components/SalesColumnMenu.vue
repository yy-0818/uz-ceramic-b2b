<script setup lang="ts">
import { computed, ref } from 'vue'
import { PopoverRoot, PopoverTrigger, PopoverContent, PopoverPortal } from 'radix-vue'
import { ArrowDown, ArrowUp, ChevronDown, ListFilter, X, Check } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import { useFulfillmentWords } from '@/lib/fulfillment'
import type { Column, GridRule } from '@/lib/salesGrid'
import Button from './ui/Button.vue'
const props = defineProps<{ column: Column; title: string; options: () => string[]; rule: GridRule }>()
const emit = defineEmits<{ change: [rule: GridRule] }>()
const { t } = useI18n(),
  w = useFulfillmentWords()
const open = ref(false),
  draft = ref('')
const input = ref<HTMLInputElement>()
const matches = computed(() =>
  open.value ? props.options().filter((v) => v.toLowerCase().includes(draft.value.trim().toLowerCase())) : [],
)
function focusInput(event: Event) {
  if (input.value && window.matchMedia('(pointer:fine)').matches) {
    event.preventDefault()
    input.value.focus({ preventScroll: true })
  }
}
function choose(state: string) {
  draft.value = state
  change('filter')
}
function change(action: 'filter' | 'asc' | 'desc' | 'clear') {
  const key = props.column,
    next = { ...props.rule, filters: { ...props.rule.filters } }
  if (action === 'asc' || action === 'desc') {
    if (next.sort === key && next.desc === (action === 'desc')) delete next.sort
    else {
      next.sort = key
      next.desc = action === 'desc'
    }
  } else {
    if (action === 'filter' && draft.value.trim()) next.filters[key] = draft.value.trim()
    else delete next.filters[key]
    if (action === 'clear' && next.sort === key) delete next.sort
  }
  open.value = false
  emit('change', next)
}
</script>
<template>
  <PopoverRoot v-model:open="open" @update:open="draft = rule.filters[column] ?? ''">
    <PopoverTrigger
      type="button"
      class="flex min-h-11 w-full items-center justify-between gap-1 px-2 hover:bg-primary/10 data-[state=open]:text-primary"
      :class="{ 'text-primary bg-primary/10': rule.filters[column] || rule.sort === column }"
    >
      {{ title }}
      <ListFilter v-if="rule.filters[column]" class="size-3.5" />
      <component :is="rule.sort === column ? (rule.desc ? ArrowDown : ArrowUp) : ChevronDown" class="size-3.5" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="start"
        @open-auto-focus="focusInput"
        :aria-label="title"
        :side-offset="4"
        :collision-padding="10"
        class="z-[90] w-[min(18rem,calc(100vw-20px))] max-h-[var(--radix-popover-content-available-height)] overflow-auto rounded-xl border bg-card p-3 text-sm text-card-foreground shadow-lg"
      >
        <form class="space-y-2" @submit.prevent="change('filter')">
          <div class="flex items-center justify-between">
            <strong>{{ title }}</strong>
            <button
              type="button"
              :aria-label="t('common.close')"
              class="rounded-lg p-2 hover:bg-muted"
              @click="open = false"
            >
              <X class="size-4" />
            </button>
          </div>
          <div class="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            <button
              v-for="d in ['asc', 'desc'] as const"
              :key="d"
              type="button"
              :aria-pressed="rule.sort === column && rule.desc === (d === 'desc')"
              class="flex min-h-10 items-center justify-center gap-1 rounded-md aria-pressed:bg-card aria-pressed:text-primary"
              @click="change(d)"
            >
              <component :is="d === 'asc' ? ArrowUp : ArrowDown" class="size-4 shrink-0" />
              {{ t(d === 'asc' ? 'inventory.ascending' : 'inventory.descending') }}
            </button>
          </div>
          <template v-if="column === 'invoice'">
            <button
              v-for="state in [
                'signed',
                'signing',
                'rejected',
                'void',
                'reissued',
                'invoicing',
                'unknown',
                '—',
              ] as const"
              :key="state"
              type="button"
              class="flex justify-between items-center min-h-10 w-full rounded-lg px-2 text-left hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
              :aria-pressed="draft === state"
              @click="choose(state)"
            >
              {{ state === '—' ? t('ledgerHistory.return') : w(state) }}
              <Check v-if="draft === state" class="size-4" />
            </button>
          </template>
          <input
            v-else
            ref="input"
            v-model="draft"
            :aria-label="title"
            :placeholder="title"
            :type="
              column === 'day'
                ? 'date'
                : ['boxes', 'sqm', 'price', 'usd', 'rate'].includes(column)
                  ? 'number'
                  : 'search'
            "
            step="any"
            class="field-control h-11 w-full px-2 text-base dark:[color-scheme:dark]"
          />
          <div
            v-if="column !== 'invoice' && column !== 'day' && matches.length"
            class="max-h-40 overflow-y-auto overscroll-contain rounded-lg border"
          >
            <button
              v-for="item in matches"
              :key="item"
              type="button"
              class="flex w-full items-center justify-between min-h-10 px-2 text-left hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
              :aria-pressed="draft === item"
              @click="choose(item)"
            >
              <span class="break-all">{{ item }}</span>
              <Check v-if="draft === item" class="size-4 shrink-0" />
            </button>
          </div>
          <div class="flex gap-2 sticky bottom-0 bg-card pt-1">
            <Button type="button" class="flex-1" variant="outline" @click="change('clear')">
              {{ t('ledgerHistory.clear') }}
            </Button>
            <Button v-if="column !== 'invoice'" type="submit" class="flex-1">{{ t('ledgerHistory.filters') }}</Button>
          </div>
        </form>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

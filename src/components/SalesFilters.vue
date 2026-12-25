<script setup lang="ts">
import { computed, ref } from 'vue'
import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent } from 'radix-vue'
import { ChevronDown, CalendarDays, Check, Search, RefreshCw, X } from 'lucide-vue-next'
import Button from './ui/Button.vue'
import { useI18n } from '@/lib/i18n'
const props = defineProps<{ accounts: { id: number; name: string }[]; busy: boolean; dirty: boolean }>()
const customer = defineModel<number>('customer')
const term = defineModel<string>('term', { required: true })
const start = defineModel<string>('start', { required: true })
const end = defineModel<string>('end', { required: true })
const emit = defineEmits<{ refresh: []; search: []; period: [range: 'week' | 'month' | 'previousMonth'] }>()
const { t, locale } = useI18n()
const h = (key: string) => t('ledgerHistory.' + key)
const more = computed(
  () => ({ zh: '更多筛选', en: 'More filters', ru: 'Ещё фильтры', uz: 'Qoʻshimcha filtrlar' })[locale.value],
)
const customersOpen = ref(false),
  datesOpen = ref(false),
  query = ref(''),
  from = ref(''),
  to = ref('')
const choices = computed(() =>
  props.accounts.filter((a) => (a.name + ' #' + a.id).toLowerCase().includes(query.value.trim().toLowerCase())),
)
function pick(id?: number) {
  customer.value = id
  customersOpen.value = false
  emit('search')
}
function dates(a: string, b: string) {
  start.value = a
  end.value = b
  datesOpen.value = false
  emit('search')
}
function syncDates() {
  from.value = start.value
  to.value = end.value
}
function preset(range: 'week' | 'month' | 'previousMonth') {
  datesOpen.value = false
  emit('period', range)
}
const panel =
  'z-[80] overflow-y-auto max-h-[var(--radix-popover-content-available-height)] rounded-xl border bg-card p-2 text-sm text-card-foreground shadow-lg'
</script>
<template>
  <form
    class="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
    @submit.prevent="dirty ? emit('search') : emit('refresh')"
  >
    <PopoverRoot v-model:open="customersOpen" @update:open="query = ''">
      <PopoverTrigger
        type="button"
        class="field-control flex min-w-0 h-11 items-center justify-between gap-2 px-3 text-left hover:bg-muted data-[state=open]:border-primary"
      >
        <span class="truncate">{{ accounts.find((a) => a.id === customer)?.name ?? h('all') }}</span>
        <ChevronDown class="size-4 shrink-0" />
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          align="start"
          :side-offset="6"
          :collision-padding="12"
          :class="[panel, 'w-[var(--radix-popover-trigger-width)]']"
        >
          <input
            v-model="query"
            type="search"
            :placeholder="t('common.search')"
            :aria-label="h('all')"
            class="field-control h-11 w-full px-2 text-base sm:text-sm"
          />
          <div class="mt-1 max-h-64 overflow-auto">
            <button
              type="button"
              class="flex min-h-11 w-full items-center justify-between rounded-lg px-2 hover:bg-muted"
              @click="pick()"
            >
              {{ h('all') }}
              <Check v-if="!customer" class="size-4 text-primary" />
            </button>
            <button
              v-for="a in choices"
              :key="a.id"
              type="button"
              :aria-pressed="customer === a.id"
              class="flex w-full min-h-11 items-center justify-between gap-1 rounded-lg px-2 text-left hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
              @click="pick(a.id)"
            >
              <span class="break-all">
                {{ a.name }}
                <small class="text-muted-foreground">#{{ a.id }}</small>
              </span>
              <Check v-if="customer === a.id" class="size-4 shrink-0" />
            </button>
            <p v-if="query && !choices.length" class="p-2 text-muted-foreground">
              {{ t('externalCustomers.noResults') }}
            </p>
          </div>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
    <div class="flex min-w-0 gap-2">
      <input
        v-model="term"
        type="search"
        maxlength="80"
        :placeholder="h('query')"
        :aria-label="h('query')"
        class="field-control h-11 min-w-0 flex-1 px-3 text-base sm:text-sm"
      />
      <PopoverRoot v-model:open="datesOpen" @update:open="syncDates">
        <PopoverTrigger
          type="button"
          :aria-label="more"
          :title="more"
          class="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border px-2 hover:bg-muted data-[state=open]:border-primary"
          :class="{ 'bg-primary/10 text-primary': start || end }"
        >
          <CalendarDays class="size-4" />
          <span class="hidden lg:inline">{{ more }}</span>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            align="end"
            :side-offset="6"
            :collision-padding="12"
            :class="[panel, 'w-[min(23rem,calc(100vw-24px))]']"
          >
            <form class="grid grid-cols-2 gap-2 p-1" @submit.prevent="dates(from, to)">
              <strong class="col-span-2">{{ more }}</strong>
              <div class="col-span-2 grid grid-cols-3 gap-1">
                <button
                  v-for="r in ['week', 'month', 'previousMonth'] as const"
                  :key="r"
                  type="button"
                  class="min-h-11 rounded-lg bg-muted text-xs hover:text-primary"
                  @click="preset(r)"
                >
                  {{ h(r) }}
                </button>
              </div>
              <label class="min-w-0">
                {{ h('start') }}
                <input
                  v-model="from"
                  type="date"
                  :max="to || undefined"
                  class="field-control block w-full min-w-0 h-11 px-1 dark:[color-scheme:dark]"
                />
              </label>
              <label class="min-w-0">
                {{ h('end') }}
                <input
                  v-model="to"
                  type="date"
                  :min="from || undefined"
                  class="field-control block w-full min-w-0 h-11 px-1 dark:[color-scheme:dark]"
                />
              </label>
              <Button type="button" variant="outline" @click="dates('', '')">{{ h('clear') }}</Button>
              <Button type="submit" :disabled="busy || !!(from && to && from > to)">{{ t('common.search') }}</Button>
            </form>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
      <Button
        type="submit"
        class="size-11 shrink-0 p-0"
        :disabled="busy"
        :aria-label="dirty ? t('common.search') : t('common.refresh')"
        :title="dirty ? t('common.search') : t('common.refresh')"
      >
        <Search v-if="dirty" class="size-4" />
        <RefreshCw v-else class="size-4" />
      </Button>
    </div>
    <button
      v-if="start || end"
      type="button"
      class="flex w-fit items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary sm:col-span-full"
      :title="h('clear')"
      @click="dates('', '')"
    >
      {{ start || '…' }} – {{ end || '…' }}
      <X class="size-4" />
    </button>
  </form>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertCircle, Check, ChevronRight, Loader2, Search, Star, X } from 'lucide-vue-next'
import Badge from '@/components/ui/Badge.vue'
import { useI18n } from '@/lib/i18n'
import type { PickupAccount } from './useCheckoutAccounts'

const props = defineProps<{
  kind: 'parent' | 'sub' | 'customer'
  accounts: (PickupAccount & { company_name?: string })[]
  loaded: boolean
  disabled?: boolean
}>()
const selectedId = defineModel<string>({ required: true })
const { t } = useI18n()
const isParent = computed(() => props.kind === 'parent')
const customer = computed(() => props.kind === 'customer')
const searchable = computed(() => !customer.value || props.accounts.length > 1)
const search = ref('')
const viewport = ref<HTMLElement>()
watch(
  search,
  () => {
    const box = viewport.value
    if (!box) return
    const selected = box.querySelector<HTMLElement>('button[aria-pressed="true"]')
    box.scrollTop = !search.value && selected ? selected.offsetTop : 0
  },
  { flush: 'post' },
)
const filtered = computed(() => {
  if (!searchable.value) return props.accounts
  const term = search.value.trim().toLowerCase()
  const rows = term
    ? props.accounts.filter((row) => {
        return [row.account_name, ...(isParent.value ? [row.company_name] : [row.inn, row.contract_company])].some(
          (field) => field?.toLowerCase().includes(term),
        )
      })
    : props.accounts
  // 代客下单时优先显示主联系账号，保留其他账号的目录顺序。
  return isParent.value || customer.value ? rows : [...rows].sort((a, b) => Number(b.is_main) - Number(a.is_main))
})

// A filtered-out account must not remain the target of a checkout.
watch(filtered, (rows) => {
  if (search.value.trim() && selectedId.value && !rows.some((row) => row.id === selectedId.value)) {
    selectedId.value = ''
  }
})
</script>
<template>
  <div :class="{ 'relative rounded-lg border border-border/60 bg-muted/20 flex flex-col': searchable }">
    <template v-if="searchable">
      <div
        v-if="!customer"
        class="flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-background/95 backdrop-blur rounded-t-lg"
      >
        <span
          class="inline-flex items-center justify-center h-5 w-5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold shrink-0"
        >
          {{ isParent ? '2A' : '2B' }}
        </span>
        <span class="text-sm font-semibold text-foreground">
          {{ t(isParent ? 'customer.checkout.parentAccountLabel' : 'customer.checkout.subAccountLabel') }}
        </span>
        <span class="text-[10px] font-semibold text-amber-700 uppercase tracking-wider">
          {{ t('customer.checkout.required') }}
        </span>
        <span
          v-if="loaded && !disabled"
          class="ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-mono font-bold shrink-0"
          :title="
            t(isParent ? 'customer.checkout.parentAccountCount' : 'customer.checkout.subCount', { n: filtered.length })
          "
        >
          {{ filtered.length }}
          <span class="opacity-60">/{{ accounts.length }}</span>
        </span>
      </div>
      <div class="relative px-3 py-1.5 border-b border-border/60">
        <Search
          class="absolute left-5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none"
        />
        <input
          v-model="search"
          type="search"
          :aria-label="t(isParent ? 'customer.checkout.parentSearchPh' : 'customer.checkout.subSearchPh')"
          :placeholder="t(isParent ? 'customer.checkout.parentSearchPh' : 'customer.checkout.subSearchPh')"
          :disabled="disabled"
          class="w-full h-8 pl-9 pr-9 text-xs rounded-md border border-input bg-background focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <button
          v-if="search"
          type="button"
          class="absolute right-5 top-1/2 -translate-y-1/2 h-5 w-5 inline-flex items-center justify-center rounded text-muted-foreground hover:bg-muted"
          :title="t('common.clear')"
          @click="search = ''"
        >
          <X class="h-3 w-3" />
        </button>
      </div>
    </template>
    <div
      v-if="disabled"
      class="m-2 flex gap-2 border border-dashed border-border text-muted-foreground rounded-lg p-3 text-xs"
    >
      <ChevronRight class="h-4 w-4 shrink-0 mt-0.5" />
      <p class="leading-relaxed">{{ t('customer.checkout.pickParentFirst') }}</p>
    </div>
    <div
      v-else-if="!loaded"
      class="flex items-center gap-2 text-xs text-muted-foreground"
      :class="searchable ? 'px-3 py-4' : 'py-1.5'"
    >
      <Loader2 class="h-3.5 w-3.5 animate-spin" />
      {{ t(isParent ? 'customer.checkout.loadingParents' : 'customer.checkout.loadingSubs') }}
    </div>
    <div
      v-else-if="!accounts.length"
      class="flex border border-amber-200 bg-amber-50 text-amber-900 rounded-lg p-2.5 text-xs"
      :class="searchable ? 'm-2 gap-2' : 'gap-2.5'"
    >
      <AlertCircle class="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
      <p class="leading-relaxed">{{ t(isParent ? 'customer.checkout.noParents' : 'customer.checkout.noSubs') }}</p>
    </div>
    <div
      v-else-if="filtered.length === 0"
      class="h-72 lg:h-[360px] flex gap-2 border border-border bg-muted/40 text-muted-foreground rounded-lg p-2.5 text-xs"
    >
      <Search class="h-4 w-4 shrink-0 mt-0.5" />
      <p class="leading-relaxed">{{ t('customer.checkout.noSearchMatch') }}</p>
    </div>
    <div v-else class="relative">
      <div
        ref="viewport"
        class="relative overflow-y-auto overscroll-contain max-h-72 lg:max-h-[360px] [scrollbar-gutter:stable]"
        :class="{ 'p-2 h-72 lg:h-[360px]': searchable }"
        :data-testid="kind + '-account-list-scroll'"
      >
        <div :class="isParent ? 'space-y-1.5' : ['grid grid-cols-1 gap-2', { 'sm:grid-cols-2': customer }]">
          <button
            v-for="row in filtered"
            :key="row.id"
            type="button"
            :aria-pressed="selectedId === row.id"
            class="w-full text-left rounded-lg border-2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="[
              isParent ? 'p-2' : 'p-2.5',
              selectedId === row.id
                ? 'border-primary bg-primary/5 shadow-sm'
                : 'border-border/60 hover:border-primary/40 hover:bg-muted/40',
            ]"
            @click="selectedId = row.id"
          >
            <div class="flex" :class="[isParent ? 'gap-2' : 'gap-2.5', searchable ? 'items-center' : 'items-start']">
              <div
                class="h-4 w-4 rounded-full border-2 shrink-0 flex items-center justify-center transition"
                :class="[
                  selectedId === row.id ? 'border-primary bg-primary' : 'border-muted-foreground/40',
                  { 'mt-0.5': !searchable },
                ]"
              >
                <Check v-if="selectedId === row.id" class="h-3 w-3 text-primary-foreground" />
              </div>
              <div v-if="isParent" class="min-w-0 flex-1">
                <p class="font-mono text-sm font-semibold truncate leading-snug">{{ row.account_name }}</p>
                <p class="text-[10px] text-muted-foreground truncate leading-tight">{{ row.company_name }}</p>
              </div>
              <div v-else class="flex-1" :class="searchable ? 'min-w-0' : 'min-w-[7rem]'">
                <div class="flex items-center gap-1.5" :class="searchable ? 'min-w-0' : 'flex-wrap'">
                  <span class="font-mono text-sm font-semibold truncate">{{ row.account_name }}</span>
                  <Badge v-if="row.is_main" class="bg-amber-100 text-amber-800 border-amber-200 text-[10px] shrink-0">
                    <Star class="h-3 w-3 mr-0.5 fill-current" />
                    {{ t('customer.checkout.mainBadge') }}
                  </Badge>
                  <Badge v-if="row.status === 'inactive'" class="text-[10px] shrink-0">
                    {{ t('customer.checkout.inactive') }}
                  </Badge>
                </div>
                <p
                  v-if="row.inn && row.inn !== '-'"
                  class="text-[10px] text-muted-foreground mt-0.5 font-mono"
                  :class="{ truncate: searchable }"
                >
                  INN {{ row.inn }}
                </p>
                <p v-if="row.contract_company" class="mt-1 text-xs leading-relaxed break-words">
                  <span class="text-muted-foreground">{{ t('funds.company') }} ·</span>
                  {{ row.contract_company }}
                </p>
              </div>
            </div>
          </button>
        </div>
      </div>
      <div
        v-if="searchable"
        class="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-muted/60 to-transparent rounded-b-lg"
        aria-hidden="true"
      />
    </div>
    <p v-if="!searchable && accounts.length" class="text-[10px] text-muted-foreground/70 mt-2">
      {{ t('customer.checkout.subAccountPick') }}
    </p>
  </div>
</template>

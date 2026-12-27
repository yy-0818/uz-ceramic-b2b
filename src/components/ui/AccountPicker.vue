<script setup lang="ts">
import { ref, computed } from 'vue'
import { Check, ChevronDown, Search } from 'lucide-vue-next'
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxTrigger,
  ComboboxViewport,
} from 'radix-vue'
import { useI18n } from '@/lib/i18n'
const { t } = useI18n()
const props = defineProps<{
  options: { value: string; label: string; inn?: string | null; company?: string | null; search?: string }[]
  label: string
  portalTarget?: HTMLElement
}>()
const model = defineModel<string>({ required: true })
const entries = computed(
  () =>
    new Map(
      props.options.map((o) => [
        o.value,
        {
          label: o.label,
          text: [o.label, o.inn, o.company, o.search].filter(Boolean).join(' ').toLowerCase(),
        },
      ]),
    ),
)
const display = (id: string) => entries.value.get(id)?.label ?? ''
const filter = (ids: string[], term: string) => {
  const query = term.trim().toLowerCase()
  return ids.filter((id) => entries.value.get(id)?.text.includes(query))
}
const open = ref(false)
</script>
<template>
  <ComboboxRoot v-model="model" v-model:open="open" :filter-function="filter" :display-value="display">
    <ComboboxAnchor
      class="field-control flex h-11 items-center gap-2 px-3 focus-within:ring-2 focus-within:ring-ring/40"
    >
      <Search class="size-4 shrink-0 text-muted-foreground" />
      <ComboboxInput
        :aria-label="label"
        :placeholder="t('common.search')"
        autocomplete="off"
        class="w-0 flex-1 truncate bg-transparent text-base outline-none sm:text-sm"
        @click="open = true"
        @focus="($event.target as HTMLInputElement).select()"
      />
      <ComboboxTrigger :aria-label="label" class="grid size-9 place-items-center">
        <ChevronDown class="size-4 motion-safe:transition-transform" :class="{ 'rotate-180': open }" />
      </ComboboxTrigger>
    </ComboboxAnchor>
    <ComboboxPortal :to="portalTarget ?? 'body'">
      <ComboboxContent
        position="popper"
        align="start"
        :collision-padding="12"
        :side-offset="5"
        class="menu-surface w-[var(--radix-popper-anchor-width)]"
      >
        <ComboboxViewport
          class="max-h-[min(19rem,42dvh,var(--radix-popper-available-height))] overflow-y-auto overscroll-contain p-1"
        >
          <ComboboxEmpty class="p-4 text-sm text-muted-foreground">
            {{ t('externalCustomers.noResults') }}
          </ComboboxEmpty>
          <ComboboxItem v-for="o in options" :key="o.value" :value="o.value" class="menu-option justify-between">
            <span class="min-w-0 flex-1 break-words">
              <span class="block font-semibold">{{ o.label }}</span>
              <span v-if="o.inn" class="mt-1 block text-xs font-normal tabular-nums text-muted-foreground">
                INN {{ o.inn }}
              </span>
              <span v-if="o.company" class="mt-1 block text-xs font-normal leading-relaxed [overflow-wrap:anywhere]">
                <span class="text-muted-foreground">{{ t('funds.company') }} ·</span>
                {{ o.company }}
              </span>
            </span>
            <ComboboxItemIndicator><Check class="size-4" /></ComboboxItemIndicator>
          </ComboboxItem>
        </ComboboxViewport>
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>

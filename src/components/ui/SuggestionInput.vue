<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxViewport,
} from 'radix-vue'

const props = defineProps<{ label: string; options: readonly string[]; maxlength?: number }>()
const model = defineModel<string>({ required: true })
const open = ref(false)
// A name or model may be new. Only explicit selection may replace the typed text.
const matches = computed(() => {
  if (!open.value) return []
  const query = model.value.trim().toLowerCase()
  const items = new Set<string>()
  for (const value of props.options) {
    if (value && value.toLowerCase().includes(query)) items.add(value)
    if (items.size === 50) break
  }
  return [...items]
})
</script>
<template>
  <ComboboxRoot
    v-model:open="open"
    v-model:search-term="model"
    :reset-search-term-on-blur="false"
    :reset-search-term-on-select="false"
    class="suggestion-input min-w-0"
    @update:model-value="(value) => (model = String(value))"
  >
    <ComboboxAnchor>
      <ComboboxInput
        :aria-label="label"
        :placeholder="label"
        :maxlength="maxlength"
        autocomplete="off"
        class="field-control h-11 w-full min-w-0 px-2.5 text-base md:h-10 md:text-sm"
        @click="open = true"
      />
    </ComboboxAnchor>
    <ComboboxPortal v-if="matches.length">
      <ComboboxContent
        position="popper"
        align="start"
        :collision-padding="12"
        :side-offset="5"
        class="menu-surface w-[max(12rem,var(--radix-popper-anchor-width))]"
      >
        <ComboboxViewport
          class="max-h-[min(42dvh,var(--radix-popper-available-height))] overflow-y-auto overscroll-contain p-1"
        >
          <ComboboxItem v-for="value in matches" :key="value" :value="value" class="menu-option">
            {{ value }}
          </ComboboxItem>
        </ComboboxViewport>
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>

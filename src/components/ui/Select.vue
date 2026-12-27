<script
  setup
  lang="ts"
  generic="Value extends string | number, Option extends { value: Value; label: string; disabled?: boolean }"
>
import { computed } from 'vue'
import { Check, ChevronDown } from 'lucide-vue-next'
import {
  SelectContent,
  SelectIcon,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'radix-vue'
import { cn } from '@/lib/utils'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  options: readonly Option[]
  placeholder?: string
  portalTarget?: HTMLElement
  disabled?: boolean
  iconOnly?: boolean
  class?: string
}>()
const model = defineModel<Value>()
const selectedLabel = computed(
  () => props.options.find(({ value }) => value === model.value)?.label ?? props.placeholder,
)
// Radix reserves the empty string for clearing the selection.
const encode = (value: Value) => JSON.stringify(value)
const select = (key: string) => {
  const option = props.options.find(({ value }) => encode(value) === key)
  if (option) model.value = option.value
}
</script>

<template>
  <SelectRoot :model-value="model === undefined ? '' : encode(model)" :disabled="disabled" @update:model-value="select">
    <SelectTrigger
      v-bind="$attrs"
      :class="
        cn(
          'group/select field-control inline-flex h-11 min-w-0 items-center justify-between gap-2 px-3.5 text-left text-sm hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 data-[state=open]:border-primary/50 disabled:cursor-not-allowed disabled:opacity-50',
          props.class,
        )
      "
    >
      <span v-if="iconOnly" class="grid place-items-center"><slot name="selected" :label="selectedLabel" /></span>
      <span v-else class="min-w-0 flex-1 truncate">
        <SelectValue>
          <slot name="selected" :label="selectedLabel">{{ selectedLabel }}</slot>
        </SelectValue>
      </span>
      <slot name="selected-extra" />
      <SelectIcon v-if="!iconOnly" as-child>
        <ChevronDown
          class="h-4 w-4 shrink-0 text-muted-foreground group-data-[state=open]/select:rotate-180 motion-safe:transition-transform"
        />
      </SelectIcon>
    </SelectTrigger>
    <SelectPortal :to="props.portalTarget ?? 'body'">
      <SelectContent
        position="popper"
        align="start"
        :side-offset="5"
        :collision-padding="12"
        class="menu-surface max-h-[min(20rem,var(--radix-select-content-available-height))] w-max min-w-[min(var(--radix-select-trigger-width),var(--radix-select-content-available-width))] max-w-[var(--radix-select-content-available-width)]"
      >
        <SelectViewport class="overscroll-contain p-1">
          <SelectItem
            v-for="option in options"
            :key="encode(option.value)"
            :value="encode(option.value)"
            :disabled="option.disabled"
            class="menu-option relative pr-9"
          >
            <span class="min-w-0 flex-1">
              <SelectItemText>{{ option.label }}</SelectItemText>
            </span>
            <slot name="option-extra" :option="option" />
            <SelectItemIndicator class="absolute right-3 text-primary"><Check class="h-4 w-4" /></SelectItemIndicator>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>

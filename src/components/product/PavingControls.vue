<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
import PreviewRange from './PreviewRange.vue'
const { t } = useI18n()
const staggered = defineModel<boolean>('staggered', { required: true })
const gap = defineModel<number>('gap', { required: true })
const grout = defineModel<string>('grout', { required: true })
const groutOptions = computed(() => [
  { value: '#b4b0a8', label: t('materialPreview.groutGray') },
  { value: '#e9e7e1', label: t('materialPreview.groutWhite') },
  { value: '#c9b99f', label: t('materialPreview.groutBeige') },
  { value: '#53534f', label: t('materialPreview.groutDark') },
])
</script>
<template>
  <div class="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
    <Button
      variant="ghost"
      class="h-auto min-h-11 whitespace-normal rounded-lg max-sm:px-2 max-sm:text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
      :aria-pressed="!staggered"
      @click="staggered = false"
    >
      {{ t('materialPreview.grid') }}
    </Button>
    <Button
      variant="ghost"
      class="h-auto min-h-11 whitespace-normal rounded-lg max-sm:px-2 max-sm:text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
      :aria-pressed="staggered"
      @click="staggered = true"
    >
      {{ t('materialPreview.staggered') }}
    </Button>
  </div>
  <label class="flex min-w-0 items-center gap-3 text-sm">
    <span class="shrink-0">{{ t('materialPreview.gap') }}</span>
    <PreviewRange v-model="gap" :min="1" :max="8" :label="t('materialPreview.gap')" />
    <span class="w-10 shrink-0 text-right text-xs tabular-nums" aria-hidden="true">{{ gap }} {{ t('common.mm') }}</span>
  </label>
  <div class="flex items-center justify-between gap-2 px-1 text-sm">
    <span>{{ t('materialPreview.grout') }}</span>
    <div class="flex">
      <button
        v-for="option in groutOptions"
        :key="option.value"
        type="button"
        :aria-label="option.label"
        :title="option.label"
        :aria-pressed="grout === option.value"
        class="grid h-10 w-10 place-items-center rounded-lg hover:bg-muted"
        @click="grout = option.value"
      >
        <span
          class="h-6 w-6 rounded-full border border-black/15"
          :class="{ 'ring-2 ring-primary ring-offset-2 ring-offset-card': grout === option.value }"
          :style="{ backgroundColor: option.value }"
        />
      </button>
    </div>
  </div>
</template>

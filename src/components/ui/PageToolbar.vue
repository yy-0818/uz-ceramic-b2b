<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import Button from './Button.vue'

defineProps<{ title: string; back: () => void }>()
const { t } = useI18n()
</script>

<template>
  <header class="glass page-toolbar flex min-h-14 shrink-0 flex-wrap items-center gap-2 px-2 py-1.5 sm:px-3">
    <Button size="icon" variant="ghost" class="shrink-0" :aria-label="t('common.back')" @click="back()">
      <ArrowLeft class="size-4" />
    </Button>
    <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
      <h1 class="min-w-0 break-words text-base font-semibold leading-6 tracking-tight sm:text-lg sm:leading-6">
        {{ title }}
      </h1>
      <slot name="meta" />
    </div>
    <slot />
  </header>
</template>

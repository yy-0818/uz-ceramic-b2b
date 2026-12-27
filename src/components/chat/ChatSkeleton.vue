<script setup lang="ts">
import Skeleton from '@/components/ui/Skeleton.vue'
import { vLoadingSurface } from '@/directives/loadingSurface'
import { useI18n } from '@/lib/i18n'
defineProps<{ contacts?: boolean }>()
const { t } = useI18n()
</script>
<template>
  <div v-loading-surface role="status" class="min-h-0 overflow-hidden p-2" :aria-label="t('chat.loading')">
    <template v-if="contacts">
      <div v-for="n in 7" :key="n" class="flex items-center gap-3 py-3">
        <Skeleton variant="circle" class="size-10 shrink-0" />
        <div class="flex-1 space-y-2">
          <Skeleton class="h-3 w-2/5" />
          <Skeleton class="h-3" :class="n % 2 ? 'w-4/5' : 'w-3/5'" />
        </div>
      </div>
    </template>
    <div v-else class="mx-auto flex max-w-3xl flex-col gap-5 py-3">
      <Skeleton class="mx-auto h-3 w-20" />
      <Skeleton
        v-for="(width, i) in [54, 36, 64, 46, 32]"
        :key="i"
        class="rounded-2xl"
        :style="{ width: width + '%', animationDelay: -i * 160 + 'ms' }"
        :class="[i % 2 ? 'self-end rounded-br-sm' : 'rounded-bl-sm', i === 2 ? 'h-20' : 'h-12'].join(' ')"
      />
    </div>
  </div>
</template>

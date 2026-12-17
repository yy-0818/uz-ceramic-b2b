<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/lib/i18n'
import Button from '@/components/ui/Button.vue'
const props = defineProps<{ page: number; total: number; pageSize: number }>()
const emit = defineEmits<{ 'update:page': [number] }>()
const pages = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)))
const { t } = useI18n()
</script>
<template>
  <nav
    v-if="pages > 1"
    :aria-label="t('productMedia.pages')"
    class="flex items-center justify-center gap-4 pt-4 md:pb-4"
  >
    <Button variant="outline" :disabled="page <= 1" @click="emit('update:page', page - 1)">
      {{ t('productMedia.previousPage') }}
    </Button>
    <span class="text-sm tabular-nums">{{ page }} / {{ pages }}</span>
    <Button variant="outline" :disabled="page >= pages" @click="emit('update:page', page + 1)">
      {{ t('productMedia.nextPage') }}
    </Button>
  </nav>
</template>

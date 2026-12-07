<script setup lang="ts">
import { computed, defineAsyncComponent, onDeactivated, ref, watch } from 'vue'
import { ImageOff, ZoomIn } from 'lucide-vue-next'
import { productImageUrl, type ImageVariant } from '@/lib/productImages'
import { useI18n } from '@/lib/i18n'

const props = withDefaults(
  defineProps<{
    url: string | null | undefined
    model: string
    variant?: ImageVariant
    zoomable?: boolean
    lazy?: boolean
  }>(),
  { variant: 'list', zoomable: false, lazy: true },
)
const Viewer = defineAsyncComponent(() => import('./ProductImageViewer.vue'))
const { t } = useI18n()
const failed = ref(false)
const open = ref(false)
const source = computed(() => productImageUrl(props.url, props.variant))
watch(source, () => {
  failed.value = false
  open.value = false
})
onDeactivated(() => {
  open.value = false
})
</script>

<template>
  <div class="relative h-full w-full bg-muted/30">
    <img
      v-if="source && !failed"
      :src="source"
      :alt="model"
      :loading="lazy ? 'lazy' : 'eager'"
      decoding="async"
      class="h-full w-full object-contain"
      @error="failed = true"
    />
    <div v-else class="flex h-full min-h-16 w-full flex-col items-center justify-center gap-1 text-muted-foreground/60">
      <ImageOff class="h-7 w-7" />
      <span class="text-xs">{{ t(failed ? 'productMedia.loadFailed' : 'customer.catalog.noImage') }}</span>
    </div>
    <button
      v-if="zoomable && source && !failed"
      type="button"
      :aria-label="t('productMedia.enlarge', { model })"
      class="absolute inset-0 flex items-end justify-end rounded-sm p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      @click.stop="open = true"
    >
      <span class="flex items-center gap-1 rounded-full bg-background/90 px-3 py-1.5 text-xs shadow-sm backdrop-blur">
        <ZoomIn class="h-4 w-4" />
        {{ t('productMedia.viewLarge') }}
      </span>
    </button>
    <Viewer v-if="open && url" v-model:open="open" :url="url" :model="model" />
  </div>
</template>

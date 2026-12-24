<script setup lang="ts">
import { catalogCors } from '@/lib/catalogCaption'
import { sampleStyle, fitCatalogImage } from '@/lib/catalogSheets'
import { ref, watch } from 'vue'
import { ImageOff } from 'lucide-vue-next'
import { productImageUrl } from '@/lib/productImages'
import { useI18n } from '@/lib/i18n'

const props = defineProps<{ url: string | null }>()
const { t } = useI18n()
const src = ref<string | null>(null)
const fraction = ref<number>()
watch(
  () => props.url,
  (url) => {
    fraction.value = undefined
    src.value = productImageUrl(url, 'list')
  },
  { immediate: true },
)
function loaded(event: Event) {
  const img = event.currentTarget as HTMLImageElement
  fraction.value = fitCatalogImage(img)
}
</script>
<template>
  <span
    class="sample-face tile-thumbnail relative grid shrink-0 place-items-center overflow-hidden rounded-lg border border-border/60"
  >
    <img
      v-if="src"
      :key="src"
      :crossorigin="catalogCors(src)"
      :src="src"
      alt=""
      loading="lazy"
      decoding="async"
      class="absolute inset-0 size-full"
      :class="{ 'opacity-0': !fraction }"
      :style="[{ '--tile-visible': fraction }, sampleStyle(src)]"
      @load="loaded"
      @error="src = src === url ? null : url"
    />
    <span v-if="src && !fraction" class="absolute inset-0 bg-muted motion-safe:animate-pulse" />
    <span
      v-if="!src"
      class="text-muted-foreground"
      :title="t(url ? 'productMedia.loadFailed' : 'customer.catalog.noImage')"
    >
      <ImageOff class="size-5" />
    </span>
  </span>
</template>

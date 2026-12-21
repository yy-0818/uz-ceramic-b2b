<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch, defineAsyncComponent } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowLeftRight, ChevronRight, Check } from 'lucide-vue-next'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useI18n } from '@/lib/i18n'
import { productImageUrl } from '@/lib/productImages'
import { surface } from '@/lib/tileFinish'
import { tileSpecification, type TileSpecification } from '@/lib/tileSpecification'
import type { ShowroomLayout } from '@/lib/tilePreviewFaces'
import ProductShowroom from '@/components/product/ProductShowroom.vue'
import Card from '@/components/ui/Card.vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
const Preview = defineAsyncComponent(() => import('@/components/product/ProductMaterialPreview.vue'))
const { t } = useI18n()
const route = useRoute()
const { fetchCatalogSummary } = useProducts()
const rows = shallowRef<ProductWithColors[]>([])
const loading = ref(true),
  failed = ref(false),
  preview = ref(false)
const query = ref(''),
  target = ref<'floor' | 'wall'>('floor'),
  floor = ref(''),
  wall = ref('')
const image = (p: ProductWithColors) => p.image_url || p.image_urls?.[0] || ''
const primary = computed(() => rows.value.find((p) => p.product_id === floor.value))
const secondary = computed(() => rows.value.find((p) => p.product_id === wall.value))
const matches = computed(() =>
  rows.value.filter((p) => p.model.toLowerCase().includes(query.value.trim().toLowerCase())),
)
const split = ref<ShowroomLayout>({ columns: 0, rows: 0 })
const dimensions = ref<TileSpecification>()
watch(floor, () => {
  dimensions.value = undefined
  split.value = { columns: 0, rows: 0 }
})
const spec = (p: ProductWithColors) => tileSpecification(p.category, p.model, p.conversion_rate)
const finish = (p: ProductWithColors) => surface(p.category, new Map())
const pair = computed(() => {
  const p = secondary.value
  if (!p) return
  const size = spec(p)
  return { url: image(p), width: size?.width ?? 600, height: size?.height ?? 600, finish: finish(p).finish ?? 'satin' }
})
function pick(id: string) {
  if (target.value === 'wall') wall.value = id
  else floor.value = id
}
function swap() {
  if (!wall.value) return
  const prior = floor.value
  floor.value = wall.value
  wall.value = prior
}
async function load() {
  loading.value = true
  failed.value = false
  try {
    rows.value = (await fetchCatalogSummary()).filter((p) => image(p))
    floor.value =
      rows.value.find((p) => p.product_id === route.query.product)?.product_id ?? rows.value[0]?.product_id ?? ''
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>
<template>
  <div class="gallery grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_clamp(19rem,30vw,26rem)]">
    <Card v-if="loading || failed || !primary" class="p-8 text-center lg:col-span-2">
      <Button v-if="failed" @click="load">{{ t('feedback.failed') }} · {{ t('common.refresh') }}</Button>
      <p v-else>{{ t(loading ? 'common.loading' : 'gallery.empty') }}</p>
    </Card>
    <template v-else>
      <Card class="overflow-hidden min-w-0">
        <ProductShowroom
          :key="JSON.stringify([floor, wall])"
          initial-mode="floor"
          :wall-tile="pair"
          :model="primary.model"
          :url="image(primary)"
          :urls="primary.image_urls"
          :paused="preview"
          :split="split"
          :spec="spec(primary)"
          :finish="finish(primary).finish"
          :span="finish(primary).span"
          v-model:dimensions="dimensions"
          @preview="preview = true"
        />
        <div class="border-t p-2 flex items-center gap-2">
          <template v-for="slot in ['floor', 'wall'] as const" :key="slot">
            <Button
              v-if="slot === 'wall'"
              variant="ghost"
              size="icon"
              :disabled="!wall"
              :aria-label="t('gallery.swap')"
              @click="swap"
            >
              <ArrowLeftRight class="size-4" />
            </Button>
            <button
              class="flex-1 rounded-xl border text-left px-3 py-2 min-w-0 aria-pressed:border-primary aria-pressed:bg-accent"
              :aria-pressed="target === slot"
              @click="target = slot"
            >
              <span class="block text-xs text-muted-foreground">{{ t('gallery.' + slot) }}</span>
              <strong class="block text-sm truncate">
                {{ slot === 'floor' ? primary.model : secondary?.model || t('gallery.plain') }}
              </strong>
            </button>
          </template>
        </div>
        <p class="text-xs text-muted-foreground px-3 pb-3">
          {{ wall ? t('gallery.hint') + ' · ' : '' }}{{ t('gallery.note') }}
        </p>
      </Card>
      <Card class="min-w-0 overflow-hidden">
        <div class="flex items-center gap-2 p-3 border-b">
          <strong class="text-sm">{{ t('gallery.' + target) }}</strong>
          <Button v-if="target === 'wall' && wall" variant="ghost" size="sm" @click="wall = ''">
            {{ t('gallery.plain') }}
          </Button>
          <RouterLink
            v-if="target === 'floor' || wall"
            class="ml-auto text-sm text-primary flex items-center min-h-11"
            :to="{ path: '/catalog', query: { product: target === 'floor' ? floor : wall } }"
          >
            {{ t('gallery.product') }}
            <ChevronRight class="size-4" />
          </RouterLink>
        </div>
        <div class="p-2">
          <Input v-model="query" type="search" :aria-label="t('gallery.search')" :placeholder="t('gallery.search')" />
        </div>
        <div
          :key="query"
          class="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 gap-2 p-2 max-h-[44dvh] lg:max-h-[58dvh] overflow-auto"
        >
          <button
            v-for="p in matches"
            :key="p.product_id"
            class="relative min-w-0 rounded-xl border overflow-hidden aria-pressed:border-primary aria-pressed:bg-accent hover:border-primary"
            :aria-pressed="(target === 'floor' ? floor : wall) === p.product_id"
            @click="pick(p.product_id)"
          >
            <img
              :src="productImageUrl(image(p), 'list')!"
              alt=""
              loading="lazy"
              class="w-full aspect-square object-cover"
            />
            <Check
              v-if="(target === 'floor' ? floor : wall) === p.product_id"
              class="absolute right-1 top-1 size-5 p-1 bg-primary text-primary-foreground rounded-full"
            />
            <span class="block text-xs font-medium p-1.5 [overflow-wrap:anywhere]">{{ p.model }}</span>
          </button>
          <p v-if="!matches.length" class="col-span-full p-4 text-sm">{{ t('gallery.empty') }}</p>
        </div>
      </Card>
      <Preview
        v-if="preview"
        v-model:split="split"
        v-model:dimensions="dimensions"
        :spec="spec(primary)"
        :finish="finish(primary).finish"
        :span="finish(primary).span"
        :url="image(primary)"
        :model="primary.model"
        @close="preview = false"
      />
    </template>
  </div>
</template>
<style scoped>
.gallery :deep(.showroom-panel) {
  --stage-height: clamp(16rem, 39svh, 30rem);
}
@media (min-width: 1024px) {
  .gallery :deep(.showroom-panel) {
    --stage-height: clamp(24rem, 58svh, 52rem);
  }
}
</style>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import ProductCardSkeleton from '@/components/ui/ProductCardSkeleton.vue'
import ProductImage from '@/components/product/ProductImage.vue'
import { useProducts, type ProductWithColors } from '@/composables/useProducts'
import { useI18n } from '@/lib/i18n'

const { t } = useI18n()
const { fetchAllWithColors } = useProducts()
const products = ref<ProductWithColors[]>([])
const loading = ref(true)
const failed = ref(false)

onMounted(async () => {
  try {
    products.value = await fetchAllWithColors()
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <h1 class="mb-4 text-lg font-semibold">{{ t('nav.allProducts') }}</h1>
  <p v-if="failed" role="alert" class="form-error">{{ t('catalogUi.loadFailed') }}</p>
  <p v-else-if="!loading && !products.length" class="text-sm text-muted-foreground">
    {{ t('customer.catalog.emptyNoProducts') }}
  </p>
  <div v-else :aria-busy="loading" class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
    <template v-if="loading">
      <span class="sr-only">{{ t('common.loading') }}</span>
      <ProductCardSkeleton v-for="index in 8" :key="index" />
    </template>
    <article v-for="product in products" :key="product.product_id" class="overflow-hidden rounded-xl border bg-card">
      <ProductImage :url="product.image_url" :model="product.model" media-class="aspect-[4/3] w-full" />
      <div class="p-2.5">
        <h2 class="break-all font-mono text-sm font-semibold">{{ product.model }}</h2>
        <p class="text-xs text-muted-foreground">{{ product.category }}</p>
      </div>
    </article>
  </div>
</template>

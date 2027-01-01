<script setup lang="ts">
import { catalogCategoryLabel } from '@/lib/catalogCategoryLabel'
import { Box } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import type { ProductWithColors } from '@/composables/useProducts'
import Badge from '@/components/ui/Badge.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CatalogBoxRates from './CatalogBoxRates.vue'
import ProductImage from './ProductImage.vue'

defineProps<{ p: ProductWithColors; availableBoxes: number; area?: string }>()
const emit = defineEmits<{ open: [] }>()
const { t, numberLocale } = useI18n()
</script>

<template>
  <Card
    class="tile-card cursor-pointer overflow-hidden transition-colors hover:border-primary/40 active:scale-[0.98]"
    @click="emit('open')"
  >
    <ProductImage
      :url="p.image_url"
      :urls="p.image_urls"
      :model="p.model"
      variant="list"
      catalog
      media-class="aspect-square !h-auto"
      caption-class="tile-caption flex-wrap px-2 pt-3 sm:px-2.5 sm:pt-4"
    >
      <template #badge>
        <Badge class="absolute left-1.5 top-1.5 bg-background/85 px-1.5 py-0.5 text-[10px] text-foreground">
          {{ catalogCategoryLabel(p.category) }}
        </Badge>
      </template>
      <template #caption>
        <p class="min-w-[7ch] flex-1 text-base font-semibold tracking-tight leading-tight" :title="p.model">
          <button
            type="button"
            class="block w-full truncate text-left focus-visible:outline-primary"
            @click.stop="emit('open')"
          >
            {{ p.model }}
          </button>
        </p>
      </template>
    </ProductImage>
    <CardContent class="tile-details space-y-2 px-3 pb-3 pt-2 sm:px-4 sm:pb-4">
      <p v-if="p.reserved_boxes" class="text-xs font-medium tabular-nums text-primary">
        {{ t('inventory.included', { n: p.reserved_boxes.toLocaleString(numberLocale) }) }}
      </p>
      <p v-if="p.remark" class="line-clamp-1 text-xs text-muted-foreground" :title="p.remark">
        {{ p.remark }}
      </p>
      <div class="tile-stock flex items-center flex-wrap justify-between gap-2 pt-0.5 text-xs">
        <CatalogBoxRates :product="p" />
        <span
          class="inline-flex items-center gap-1 rounded-full px-2 py-1 font-semibold tabular-nums"
          :class="availableBoxes > 0 ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground'"
        >
          <Box class="h-3 w-3" />
          {{
            availableBoxes > 0
              ? `${availableBoxes.toLocaleString(numberLocale)} ${t('customer.catalog.box')}`
              : t('catalogUi.unavailable')
          }}
        </span>
      </div>
      <p v-if="area" class="tile-area text-right text-sm font-medium tabular-nums text-muted-foreground">{{ area }}</p>
    </CardContent>
  </Card>
</template>

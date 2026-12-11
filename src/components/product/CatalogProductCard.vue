<script setup lang="ts">
import { Box } from 'lucide-vue-next'
import { useI18n } from '@/lib/i18n'
import type { ProductWithColors } from '@/composables/useProducts'
import Badge from '@/components/ui/Badge.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import ProductImage from './ProductImage.vue'

defineProps<{ p: ProductWithColors; availableBoxes: number }>()
const emit = defineEmits<{ open: [] }>()
const { t } = useI18n()
</script>

<template>
  <Card
    class="cursor-pointer overflow-hidden transition-all hover:border-primary/40 hover:shadow-md hover:shadow-primary/5 active:scale-[0.98]"
    style="content-visibility: auto; contain-intrinsic-size: auto 280px"
    @click="emit('open')"
  >
    <ProductImage
      :url="p.image_url"
      :urls="p.image_urls"
      :model="p.model"
      variant="list"
      media-class="aspect-[4/3] !h-auto"
      caption-class="px-3 pt-3"
    >
      <template #badge>
        <Badge
          class="absolute left-1.5 top-1.5 bg-background/85 px-1.5 py-0.5 text-[10px] text-foreground backdrop-blur"
        >
          {{ p.category }}
        </Badge>
      </template>
      <template #caption>
        <p class="min-w-0 flex-1 text-sm font-semibold tracking-tight leading-tight" :title="p.model">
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
    <CardContent class="space-y-2 px-3 pb-3 pt-2">
      <p v-if="p.remark" class="line-clamp-1 text-xs text-muted-foreground" :title="p.remark">
        {{ p.remark }}
      </p>
      <div class="flex items-center flex-wrap justify-between gap-2 pt-0.5 text-xs">
        <span class="text-muted-foreground">
          {{ p.conversion_rate }}
          <span class="text-[10px]">м²/ящ</span>
        </span>
        <span
          class="inline-flex items-center gap-1 rounded-full px-2 py-1 font-semibold tabular-nums"
          :class="availableBoxes > 0 ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'"
        >
          <Box class="h-3 w-3" />
          {{
            availableBoxes > 0
              ? `${availableBoxes.toLocaleString()} ${t('customer.catalog.box')}`
              : t('catalogUi.unavailable')
          }}
        </span>
      </div>
    </CardContent>
  </Card>
</template>

<script setup lang="ts">
import ShowroomLoading from '@/components/product/ShowroomLoading.vue'
import { pageSection } from '@/components/ui/pageSection'
import { h, computed } from 'vue'
import { useRoute } from 'vue-router'
import { sharedShowroom } from '@/lib/sharedShowroom'
import { useI18n } from '@/lib/i18n'
import { roomSize } from '@/lib/roomPlan'
const loadingScene = () => h(ShowroomLoading, { label: t('gallery.title') })
const Facade = pageSection(() => import('@/components/product/FacadeShowroom.vue'), loadingScene)
const Room = pageSection(() => import('@/components/product/ProductShowroom.vue'), loadingScene)
const route = useRoute()
const { t } = useI18n()
const plan = computed(() => sharedShowroom(route.query.plan))
</script>

<template>
  <main :key="route.fullPath" class="shared-showroom fixed inset-0 flex flex-col overflow-hidden bg-background">
    <p v-if="!plan" role="alert" class="m-auto">{{ t('plans.missing') }}</p>
    <Facade
      v-else-if="plan.space === 'facade'"
      readonly
      :main="plan.main"
      :accent="plan.accent"
      :initial-light="plan.light"
      :initial-view="plan.view"
    />
    <Room
      v-else
      readonly
      :space="plan.space"
      :patio-view="plan.patioView"
      :room-size="roomSize(plan.measure)"
      initial-mode="floor"
      :initial-light="plan.light"
      :wall-tile="
        plan.accent && {
          url: plan.accent.url,
          width: plan.accent.size?.width ?? 600,
          height: plan.accent.size?.height ?? 600,
          finish: plan.accent.finish ?? 'satin',
        }
      "
      :model="t('plans.' + plan.space)"
      :url="plan.main.url"
      :paused="false"
      :split="plan.split"
      :spec="plan.main.size"
      :finish="plan.main.finish"
      :span="plan.main.size?.height ?? 600"
      :dimensions="plan.split.settings?.size"
    />
  </main>
</template>
<style scoped>
.shared-showroom :deep(.showroom-panel) {
  --stage-height: 0px;
}
</style>

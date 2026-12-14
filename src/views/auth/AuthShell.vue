<script setup lang="ts">
import { useI18n, localeOptions, setLocale } from '@/lib/i18n'
import { ref } from 'vue'
import WaterGrid from './WaterGrid.vue'
import CeramicStage from './CeramicStage.vue'
import Card from '@/components/ui/Card.vue'
const { t, locale } = useI18n()
const stage = ref<InstanceType<typeof CeramicStage>>()
const grid = ref<InstanceType<typeof WaterGrid>>()
function follow(event: PointerEvent) {
  grid.value?.disturb(event)
  if (
    event.pointerType !== 'mouse' ||
    !matchMedia('(min-width:901px) and (prefers-reduced-motion:no-preference)').matches
  )
    return
  const root = event.currentTarget as HTMLElement
  const x = event.clientX / window.innerWidth - 0.5
  const y = event.clientY / window.innerHeight - 0.5
  stage.value?.tilt(x, y)
  root.style.setProperty('--dx', x * 48 + 'px')
  root.style.setProperty('--dy', y * 30 + 'px')
}
function leave(event: PointerEvent) {
  const root = event.currentTarget as HTMLElement
  stage.value?.tilt(0, 0)
  for (const key of ['dx', 'dy']) root.style.removeProperty('--' + key)
}
</script>

<template>
  <main class="showroom" @pointermove="follow" @pointerleave="leave">
    <WaterGrid ref="grid" />
    <header class="flex items-center justify-between gap-3 flex-wrap">
      <h1 class="font-serif text-3xl md:text-5xl tracking-tight text-white">{{ t('auth.brand') }}</h1>
      <div class="auth-lens languages text-xs" role="group" aria-label="Language">
        <button
          v-for="option in localeOptions"
          :key="option.code"
          type="button"
          :aria-pressed="locale === option.code"
          :lang="option.code"
          @click="setLocale(option.code)"
        >
          {{ option.native }}
        </button>
      </div>
    </header>
    <CeramicStage ref="stage" />
    <div class="login-panel w-full max-w-md">
      <Card class="auth-lens login-glass">
        <slot />
      </Card>

      <p class="text-center text-xs text-white mt-4 drop-shadow">
        © {{ new Date().getFullYear() }} · {{ t('auth.copyright') }}
      </p>
    </div>
  </main>
</template>

<style scoped>
@media (max-width: 900px) and (max-height: 740px) {
  .showroom {
    row-gap: 0.5rem;
    padding-top: max(0.5rem, env(safe-area-inset-top));
  }
  .showroom header {
    row-gap: 0.25rem;
    padding-bottom: 0.5rem;
  }
}
</style>

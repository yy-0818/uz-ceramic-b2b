<script setup lang="ts">
import { useI18n, localeOptions, setLocale } from '@/lib/i18n'
import { ref } from 'vue'
import WaterGrid from './WaterGrid.vue'
import CeramicStage from './CeramicStage.vue'
import Card from '@/components/ui/Card.vue'
const { t, locale } = useI18n()
const grid = ref<InstanceType<typeof WaterGrid>>()
function follow(event: PointerEvent) {
  if (
    event.pointerType !== 'mouse' ||
    !matchMedia('(min-width:901px) and (prefers-reduced-motion:no-preference)').matches
  )
    return
  const root = event.currentTarget as HTMLElement
  const x = event.clientX / window.innerWidth - 0.5
  const y = event.clientY / window.innerHeight - 0.5
  grid.value?.disturb(event)
  root.style.setProperty('--turn', x * 32 + 'deg')
  root.style.setProperty('--pitch', y * 18 + 'deg')
  root.style.setProperty('--dx', x * 48 + 'px')
  root.style.setProperty('--dy', y * 30 + 'px')
}
function leave(event: PointerEvent) {
  const root = event.currentTarget as HTMLElement
  for (const key of ['turn', 'pitch', 'dx', 'dy']) root.style.removeProperty('--' + key)
}
</script>

<template>
  <main class="showroom" @pointermove="follow" @pointerleave="leave">
    <WaterGrid ref="grid" />
    <header class="flex items-center justify-between gap-3 flex-wrap">
      <h1 class="font-serif text-3xl md:text-5xl tracking-tight text-white">{{ t('auth.brand') }}</h1>
      <div
        class="glass flex px-2 rounded-full flex-wrap items-center justify-center gap-1 text-xs"
        aria-label="Language"
      >
        <button
          v-for="option in localeOptions"
          :key="option.code"
          type="button"
          class="min-h-11 px-2 py-1 rounded-md hover:bg-muted transition"
          :class="locale === option.code ? 'text-primary font-semibold' : 'text-muted-foreground'"
          :aria-pressed="locale === option.code"
          :lang="option.code"
          @click="setLocale(option.code)"
        >
          {{ option.native }}
        </button>
      </div>
    </header>
    <CeramicStage />
    <div class="login-panel w-full max-w-md">
      <Card class="glass login-glass">
        <slot />
      </Card>

      <p class="text-center text-xs text-white mt-4 drop-shadow">
        © {{ new Date().getFullYear() }} · {{ t('auth.copyright') }}
      </p>
    </div>
  </main>
</template>

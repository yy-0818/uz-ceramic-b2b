<script setup lang="ts">
import Select from '@/components/ui/Select.vue'
import { useI18n, localeOptions, setLocale } from '@/lib/i18n'
import { Globe2 } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { brandIcon, season, snowy, year } from '@/composables/useSeason'
import Snowfall from './Snowfall.vue'
import FestiveTrim from './FestiveTrim.vue'
import WaterGrid from './WaterGrid.vue'
import CeramicStage from './CeramicStage.vue'
import Card from '@/components/ui/Card.vue'
const { t, locale } = useI18n()
const language = computed({ get: () => locale.value, set: setLocale })
const stage = ref<InstanceType<typeof CeramicStage>>()
const panel = ref<HTMLElement>()
const grid = ref<InstanceType<typeof WaterGrid>>()
function follow(event: PointerEvent) {
  grid.value?.disturb(event)
  if (
    event.pointerType !== 'mouse' ||
    !matchMedia('(min-width:901px) and (prefers-reduced-motion:no-preference)').matches
  )
    return
  const x = event.clientX / window.innerWidth - 0.5
  const y = event.clientY / window.innerHeight - 0.5
  stage.value?.tilt(x, y)
}
function leave() {
  stage.value?.tilt(0, 0)
}
</script>

<template>
  <main class="showroom" @pointermove="follow" @pointerleave="leave">
    <svg class="absolute pointer-events-none" width="0" height="0" aria-hidden="true">
      <defs>
        <filter id="auth-glass-distortion" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.001 0.005" numOctaves="1" seed="17" result="turbulence" />
          <feGaussianBlur in="turbulence" stdDeviation="3" result="softMap" />
          <feDisplacementMap in="SourceGraphic" in2="softMap" scale="200" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
    <WaterGrid ref="grid" />
    <header class="relative z-10 flex items-center justify-between gap-2 flex-wrap">
      <h1
        class="inline-flex items-center gap-2 font-semibold text-2xl sm:text-3xl md:text-5xl tracking-tight text-white"
      >
        <img :src="brandIcon" alt="" class="size-8 md:size-12" />
        {{ t('auth.brand') }}
      </h1>
      <div class="auth-lens languages text-sm">
        <div class="language-picker">
          <Globe2 aria-hidden="true" class="absolute left-3 size-4 pointer-events-none" />
          <Select
            v-model="language"
            :aria-label="t('interfaceText.language')"
            class="text-white [&_svg]:text-current"
            :options="localeOptions.map((option) => ({ value: option.code, label: option.native }))"
          />
        </div>
        <div class="language-buttons" role="group" :aria-label="t('interfaceText.language')">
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
      </div>
      <FestiveTrim v-if="season !== 'default' && season !== 'winter'" />
    </header>
    <CeramicStage ref="stage" />
    <Snowfall v-if="snowy" :panel="panel" />
    <div ref="panel" class="login-panel relative w-full max-w-md" :class="{ snowy }">
      <Card class="auth-lens login-glass">
        <slot />
      </Card>

      <p class="text-center text-xs text-white mt-4 drop-shadow">© {{ year }} · {{ t('auth.copyright') }}</p>
    </div>
  </main>
</template>

<style scoped>
.snowy::after {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  transform: translateY(-50%);
  aspect-ratio: 440 / 34;
  background: url('@/assets/season/snowcap.svg') center / 100% 100% no-repeat;
  filter: drop-shadow(0 2px 2px #00393445);
  pointer-events: none;
}
@media (forced-colors: active) {
  .snowy::after {
    display: none;
  }
}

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
@media (max-width: 900px) {
  .showroom.sign-in {
    position: fixed;
    inset-inline: 0;
    top: var(--login-top);
    height: var(--login-height);
    min-height: 0;
    grid-template-rows: auto minmax(0, 1fr) auto;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-inline: max(1rem, env(safe-area-inset-left)) max(1rem, env(safe-area-inset-right));
  }
  /* Fit the display sample into the space left above the form, including when an alert wraps. */
  .sign-in .atelier {
    align-self: stretch;
    align-content: center;
    container: sample / size;
  }
  .sign-in :deep(.ceramic-title) {
    font-size: min(12cqw, 14cqh, 5svh, 3.5rem);
  }
  .sign-in :deep(.scene) {
    width: min(85cqw, 90cqh, 34svh);
  }
  @container sample (max-height: 150px) {
    .sign-in :deep(.ceramic-title),
    .sign-in :deep(.scene) {
      display: none;
    }
  }
  .sign-in .login-panel {
    max-width: 21.5rem;
  }
  .sign-in .login-glass {
    border-radius: 1.5rem;
    padding: 0;
  }
  .sign-in .login-glass :deep(input),
  .sign-in .login-glass :deep(button[type='submit']) {
    height: 2.75rem;
    min-height: 2.75rem;
    border-radius: 0.875rem;
  }
  .sign-in .login-panel > p {
    margin-top: 0.75rem;
  }
  .sign-in.short-screen {
    /* Reserve the footer's space until the keyboard actually needs it. */
    grid-template-rows: auto 1fr minmax(0, 1.75rem);
    padding-top: max(0.5rem, calc(env(safe-area-inset-top) - var(--login-top)));
    row-gap: 0;
  }
  .sign-in.short-screen .atelier,
  .sign-in.short-screen .login-panel > p {
    display: none;
  }
  .sign-in.short-screen .login-panel {
    align-self: end;
    margin-top: 3.25rem;
  }
  .sign-in.tight-screen {
    padding-top: max(0.25rem, calc(env(safe-area-inset-top) - var(--login-top)));
  }
  .sign-in.tight-screen header {
    padding-bottom: 0;
    border: 0;
  }
  .sign-in.tight-screen .login-panel {
    margin-top: 0.875rem;
  }
  .sign-in.form-only {
    grid-template-rows: 1fr;
  }
  .sign-in.form-only header,
  .sign-in.tight-screen .trim {
    display: none;
  }
}
</style>

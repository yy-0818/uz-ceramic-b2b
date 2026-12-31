<script setup lang="ts">
import Select from '@/components/ui/Select.vue'
import { useI18n, localeOptions, setLocale } from '@/lib/i18n'
import { Globe2 } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useMediaQuery } from '@vueuse/core'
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
const desktop = useMediaQuery('(min-width: 901px)')
const motion = useMediaQuery('(prefers-reduced-motion: no-preference)')
function follow(event: PointerEvent) {
  if (
    !motion.value ||
    (event.pointerType === 'touch' && event.target instanceof Element && event.target.closest('.auth-lens'))
  )
    return
  grid.value?.disturb(event)
  if (event.pointerType !== 'mouse' || !desktop.value) return
  const x = event.clientX / window.innerWidth - 0.5
  const y = event.clientY / window.innerHeight - 0.5
  stage.value?.tilt(x, y)
}
function leave() {
  stage.value?.tilt(0, 0)
}
</script>

<template>
  <main class="showroom" @pointermove.passive="follow" @pointerleave="leave">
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
.showroom {
  --gilt: #f3d596;
  --glaze: var(--season-accent, #70d0ad);
  --glint: var(--season-highlight, #ffdf9c);
  background:
    radial-gradient(ellipse 62% 68% at 26% 41%, #208368, transparent 88%),
    linear-gradient(132deg, #06433d, #073831 50%, #011d1b);
}
.showroom > canvas {
  opacity: 0.44;
}
.showroom::before,
.showroom::after {
  content: '';
  position: fixed;
  inset: 0;
  z-index: -2;
  pointer-events: none;
}
.showroom::before {
  background:
    radial-gradient(ellipse 70% 66% at 26% 28%, color-mix(in srgb, var(--glaze) 18%, transparent), transparent 93%),
    radial-gradient(ellipse 44% 88% at 102% 5%, color-mix(in srgb, var(--glint) 12%, transparent), transparent 82%),
    linear-gradient(155deg, transparent 52%, #001e1b52);
}
/* Two 96px tile motifs line up with the underlying 48px water grid. */
.showroom::after {
  color: color-mix(in srgb, var(--glint) 52%, #b0eee2);
  background: radial-gradient(ellipse at 47% 46%, transparent 32%, currentColor 88%);
  mask: url('@/assets/season/inlay.svg') center / 192px 96px repeat;
  opacity: 0.07;
}
.showroom header {
  border-image: linear-gradient(90deg, #bfebd444, #fcdfab80 48%, #bfebd444) 1;
}
.showroom h1 {
  letter-spacing: -0.04em;
  text-shadow: 0 2px 10px #03231d38;
}
.showroom h1 img {
  border-radius: 26%;
  box-shadow: 0 3px 9px #001d192e;
}
.showroom :deep(.ceramic-title) {
  position: relative;
  color: #ffefd4;
  font-weight: 400;
  letter-spacing: 0.09em;
  text-indent: 0.09em;
  text-shadow: 0 2px 16px #00382f7a;
}
.showroom :deep(.ceramic-title::before),
.showroom :deep(.ceramic-title::after) {
  content: '';
  position: absolute;
  top: 47%;
  width: min(8cqw, 0.9em);
  height: 1px;
  background: linear-gradient(90deg, transparent, var(--gilt));
}
.showroom :deep(.ceramic-title::before) {
  right: calc(100% + 0.21em);
}
.showroom :deep(.ceramic-title::after) {
  left: calc(100% + 0.21em);
  transform: scaleX(-1);
}
.showroom .auth-lens {
  box-shadow:
    0 12px 30px -8px #0017137a,
    0 2px 5px #00171335;
}
.showroom .auth-lens::after {
  background: linear-gradient(138deg, #d9fff51f, #caefdc08 38%, #01483821), #063e34a8;
  box-shadow:
    inset 0 0 0 1px #d1e9d844,
    inset 0 1px 0 #fff1c78c,
    inset 0 0 22px #b3fae015;
}
.showroom .language-buttons button[aria-pressed='true'] {
  background: linear-gradient(135deg, #fff7de, #f7e4b9);
  color: #073931;
}
.showroom .login-glass :deep(input:not(:focus)) {
  border-color: #d9fae94d;
}
.showroom .login-panel > p {
  color: #deefe8;
}
.snowy::after {
  content: '';
  position: absolute;
  inset: 0 0.32rem auto;
  transform: translateY(-44%);
  aspect-ratio: 440 / 27;
  background: url('@/assets/season/snowcap.svg') center / 100% 100% no-repeat;
  filter: drop-shadow(0 2px 1px #0029394a);
  pointer-events: none;
}
@media (max-width: 900px), (prefers-reduced-motion: reduce) {
  .showroom .auth-lens::before {
    filter: none;
  }
}
@media (max-width: 900px) {
  .showroom {
    background:
      radial-gradient(ellipse 75% 50% at 48% 39%, #167963, transparent),
      linear-gradient(145deg, #08443d, #052f29 64%, #011f1b);
  }
  .showroom .languages {
    border-radius: 1.125rem;
  }
}
@media (forced-colors: active) {
  .showroom::before,
  .showroom::after,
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

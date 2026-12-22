<script setup lang="ts">
import { useI18n } from '@/lib/i18n'
defineProps<{ label: string }>()
const { t } = useI18n()
</script>
<template>
  <div class="room-loading" role="status">
    <div aria-hidden="true" class="pattern"><i v-for="n in 4" :key="n" /></div>
    <strong class="text-sm font-semibold">{{ label }}</strong>
    <span class="text-xs text-muted-foreground">{{ t('common.loading') }}</span>
  </div>
</template>
<style scoped>
.room-loading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 0.35rem;
  pointer-events: none;
  color: hsl(var(--foreground));
  background: radial-gradient(ellipse at 50% 35%, hsl(var(--card)), hsl(var(--accent)));
}
.pattern {
  display: grid;
  grid-template-columns: repeat(2, 1.5rem);
  gap: 3px;
  transform: rotate(45deg);
  margin-bottom: 1.35rem;
}
.pattern i {
  aspect-ratio: 1;
  border-radius: 5px;
  background: linear-gradient(135deg, #25896e, #075542);
  box-shadow: 0 4px 10px #00322618;
}
.pattern i:nth-child(2) {
  background: linear-gradient(135deg, #e2eee8, #93c7b8);
  animation-delay: 120ms;
}
.pattern i:nth-child(4) {
  background: linear-gradient(135deg, #f2e3c6, #bd9767);
  animation-delay: 240ms;
}
.pattern i:nth-child(3) {
  animation-delay: 360ms;
}
@media (prefers-reduced-motion: no-preference) {
  .pattern i {
    animation-name: lay;
    animation-duration: 1.35s;
    animation-iteration-count: infinite;
    animation-timing-function: ease-in-out;
  }
  @keyframes lay {
    0%,
    65%,
    100% {
      transform: none;
    }
    32% {
      transform: translate(-4px, -4px) scale(0.78);
      opacity: 0.58;
    }
  }
}
</style>

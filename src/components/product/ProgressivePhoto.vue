<script lang="ts">
// Load this small colour index once, only on surfaces with catalogue photos.
let previews: Promise<Record<string, string>> | undefined
function sampleFor(key: string) {
  previews ??= import('@/assets/product-previews.json').then((m) => m.default)
  return previews.then((samples) => samples[key])
}
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ src?: string; inactive?: boolean }>()
const image = ref<HTMLImageElement>()
const ready = ref(false)
const failed = ref(false)
const sample = ref('')
const background = computed(() =>
  sample.value
    ? {
        backgroundColor: '#' + sample.value.slice(0, 6),
        '--mist': 'url(data:image/webp;base64,' + sample.value.slice(6) + ')',
      }
    : undefined,
)

watch(
  () => props.src,
  (src, _, cleanup) => {
    ready.value = failed.value = false
    sample.value = ''
    const key = src?.match(/\/assets\/v1\/([a-f0-9]{16})[a-f0-9]{48}\//)?.[1]
    if (!key) return
    let current = true
    cleanup(() => {
      current = false
    })
    void sampleFor(key)
      .then((value) => {
        if (current && !ready.value) sample.value = value || ''
      })
      .catch(() => {
        /* The original still loads if a preview chunk is unavailable. */
      })
  },
  { immediate: true },
)

async function focusPhoto(event: Event) {
  const img = event.currentTarget as HTMLImageElement
  // Fit/crop listeners run on the native load event before revealing the face.
  try {
    await img.decode()
  } catch {
    /* Some browsers reject decode on an already rendered image. */
  }
  if (img === image.value && img.naturalWidth) ready.value = true
}
</script>

<template>
  <Transition name="mist">
    <span
      v-if="src && !ready && !failed && !inactive"
      :key="src"
      aria-hidden="true"
      class="photo-mist"
      :style="background"
    />
  </Transition>
  <img
    ref="image"
    :key="src"
    v-bind="$attrs"
    :src="src"
    class="progressive-photo"
    :class="{ 'photo-ready': ready }"
    @load="focusPhoto"
    @error="failed = true"
  />
</template>

<style scoped>
.photo-mist {
  pointer-events: none;
  position: absolute;
  inset: 0;
  background: hsl(var(--muted)) center / cover no-repeat;
}
.photo-mist::before {
  content: '';
  position: absolute;
  inset: 0;
  background: var(--mist, none) center / cover no-repeat;
  filter: blur(20px);
}
.progressive-photo:not(.photo-ready) {
  opacity: 0;
}
@media (prefers-reduced-motion: no-preference) {
  .mist-leave-active {
    transition: opacity 500ms ease;
  }
  .mist-leave-to {
    opacity: 0;
  }
  .photo-ready {
    animation: photo-focus 500ms cubic-bezier(0.22, 0.65, 0.3, 1);
    /* Add scale to existing sheet rotation and thumbnail zoom, never replace them. */
    animation-composition: add;
  }
  @keyframes photo-focus {
    from {
      filter: blur(20px);
      scale: 1.04;
    }
    to {
      filter: blur(0);
      scale: 1;
    }
  }
}
</style>

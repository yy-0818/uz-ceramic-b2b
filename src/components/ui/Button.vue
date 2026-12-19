<script setup lang="ts">
import { computed } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'pressable inline-flex items-center justify-center whitespace-nowrap gap-2 rounded-[10px] text-sm font-semibold ring-offset-background transition-[background-color,color,border-color,box-shadow,transform] duration-150 ease-out active:scale-[0.98] motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100',
  {
    variants: {
      variant: {
        default:
          'liquid-action bg-primary text-primary-foreground shadow-sm shadow-primary/10 hover:bg-[#074536] dark:hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'border border-border/80 bg-card hover:border-primary/25 hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-11 sm:h-10 px-4 py-2',
        sm: 'h-11 sm:h-9 px-3',
        lg: 'h-12 px-6',
        icon: 'size-11 sm:size-10',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

type ButtonVariants = VariantProps<typeof buttonVariants>

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariants['variant']
    size?: ButtonVariants['size']
    class?: string
    disabled?: boolean
    loading?: boolean
    type?: 'button' | 'submit' | 'reset'
  }>(),
  { variant: 'default', size: 'default', type: 'button' },
)

function highlight(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement
  const box = el.getBoundingClientRect()
  el.style.setProperty('--spot-x', event.clientX - box.left + 'px')
  el.style.setProperty('--spot-y', event.clientY - box.top + 'px')
}
const classes = computed(() => cn(buttonVariants({ variant: props.variant, size: props.size }), props.class))
</script>

<template>
  <button
    @pointerenter="highlight"
    @pointerdown="highlight"
    :type="type"
    :class="classes"
    :disabled="disabled || loading"
    :aria-busy="loading || undefined"
  >
    <Loader2 v-if="loading" class="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
    <slot />
  </button>
</template>

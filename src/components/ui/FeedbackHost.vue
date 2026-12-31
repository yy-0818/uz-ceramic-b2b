<script setup lang="ts">
import { defineAsyncComponent, ref, watch } from 'vue'
import Textarea from './Textarea.vue'
import Label from './Label.vue'
import { CheckCircle2, AlertCircle, Info, X, ShieldAlert } from 'lucide-vue-next'
const Dialog = defineAsyncComponent(() => import('./Dialog.vue'))
import Button from './Button.vue'
import { useFeedback } from '@/composables/useFeedback'
import { useI18n } from '@/lib/i18n'

const { messages, confirmation, dismiss, answerConfirmation } = useFeedback()
const { t } = useI18n()
const input = ref('')
watch(confirmation, () => {
  input.value = ''
})
const icons = { success: CheckCircle2, error: AlertCircle, info: Info }
</script>

<template>
  <Teleport to="body">
    <div
      class="pointer-events-none fixed inset-x-3 bottom-20 z-[200] flex flex-col items-end gap-2 sm:inset-x-auto sm:bottom-auto sm:right-6 sm:top-6 sm:w-96"
      aria-live="polite"
      aria-relevant="additions"
    >
      <TransitionGroup name="toast">
        <div
          v-for="message in messages"
          :key="message.id"
          :role="message.tone === 'error' ? 'alert' : 'status'"
          class="pointer-events-auto flex w-full items-start gap-3 surface-float rounded-2xl border border-border/60 bg-card p-4 text-sm"
        >
          <component
            :is="icons[message.tone]"
            class="mt-0.5 h-5 w-5 shrink-0"
            :class="
              message.tone === 'success'
                ? 'text-emerald-600 dark:text-emerald-400'
                : message.tone === 'error'
                  ? 'text-destructive'
                  : 'text-primary'
            "
          />
          <p class="min-w-0 flex-1 break-words leading-relaxed">{{ message.message }}</p>
          <button
            type="button"
            :aria-label="t('common.close')"
            class="-mr-1 -mt-1 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            @click="dismiss(message.id)"
          >
            <X class="h-4 w-4" />
          </button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
  <Dialog
    v-if="confirmation"
    :open="Boolean(confirmation)"
    :title="confirmation?.title"
    :description="confirmation?.description"
    :class="confirmation?.hideHint && !confirmation.inputLabel ? '[&_.dialog-body]:hidden' : undefined"
    size="sm"
    @update:open="
      (open) => {
        if (!open) answerConfirmation(false)
      }
    "
  >
    <div v-if="confirmation?.inputLabel" class="field-group">
      <Label for="feedback-input">{{ confirmation.inputLabel }}</Label>
      <Textarea id="feedback-input" v-model="input" :placeholder="confirmation.inputPlaceholder" />
    </div>
    <div
      v-else-if="!confirmation?.hideHint"
      class="flex items-center gap-3 rounded-xl border p-4 text-sm text-muted-foreground"
      :class="confirmation?.destructive ? 'border-destructive/15 bg-destructive/5' : 'border-primary/15 bg-primary/5'"
    >
      <ShieldAlert class="h-6 w-6 shrink-0" :class="confirmation?.destructive ? 'text-destructive' : 'text-primary'" />
      <p>{{ t('feedback.confirmHint') }}</p>
    </div>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button variant="outline" @click="answerConfirmation(false)">
          {{ confirmation?.cancelText || t('common.cancel') }}
        </Button>
        <Button
          :variant="confirmation?.destructive ? 'destructive' : 'default'"
          :disabled="Boolean(confirmation?.inputLabel && !input.trim())"
          @click="answerConfirmation(true, input)"
        >
          {{ confirmation?.confirmText || t('common.confirm') }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
.toast-move {
  transition: transform 180ms ease;
}
</style>

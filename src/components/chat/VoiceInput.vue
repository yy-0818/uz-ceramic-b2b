<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { Mic, Square, X, Send } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'
const { t } = useI18n()
const emit = defineEmits<{ send: [file: File] }>()
const phase = ref<'idle' | 'asking' | 'recording' | 'stopping' | 'ready'>('idle')
const seconds = ref(0),
  preview = ref(''),
  failed = ref(false)
let recorder: MediaRecorder | undefined,
  timer: number | undefined,
  file: File | undefined,
  attempt = 0
function release() {
  window.clearInterval(timer)
  if (recorder?.state === 'recording') recorder.stop()
  recorder?.stream.getTracks().forEach((track) => track.stop())
  recorder = undefined
}
function cancel() {
  attempt++
  release()
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
  file = undefined
  phase.value = 'idle'
}
onBeforeUnmount(cancel)
function stop() {
  phase.value = 'stopping'
  release()
}
async function start() {
  const id = ++attempt
  failed.value = false
  phase.value = 'asking'
  let stream: MediaStream | undefined
  try {
    const mime = ['audio/mp4', 'audio/webm', 'audio/ogg'].find((type) => MediaRecorder.isTypeSupported(type))
    if (!mime) throw new Error()
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    if (id !== attempt) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }
    const current = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 64000 })
    recorder = current
    const parts: Blob[] = []
    current.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data)
    }
    current.onerror = () => {
      if (id === attempt) {
        cancel()
        failed.value = true
      }
    }
    current.onstop = () => {
      if (id !== attempt) return
      release()
      file = new File(parts, 'voice.' + mime.split('/')[1], { type: mime })
      if (!file.size || file.size > 10485760) {
        cancel()
        failed.value = true
        return
      }
      preview.value = URL.createObjectURL(file)
      phase.value = 'ready'
    }
    current.start()
    phase.value = 'recording'
    seconds.value = 0
    timer = window.setInterval(() => {
      if (++seconds.value >= 60) stop()
    }, 1000)
  } catch {
    stream?.getTracks().forEach((track) => track.stop())
    if (id === attempt) {
      cancel()
      failed.value = true
    }
  }
}
function send() {
  if (file) emit('send', file)
  cancel()
}
</script>
<template>
  <Button
    v-if="phase === 'idle'"
    size="icon"
    variant="ghost"
    :title="t('chat.voice')"
    :aria-label="t('chat.voice')"
    @click="start"
  >
    <Mic class="size-4" />
  </Button>
  <div v-else class="absolute inset-0 z-10 flex items-center gap-2 bg-background">
    <Button variant="ghost" size="icon" :aria-label="t('common.cancel')" @click="cancel"><X class="size-4" /></Button>
    <audio v-if="preview" controls :src="preview" class="min-w-0 flex-1 h-10" />
    <span v-else class="flex-1 text-sm text-center">
      {{ phase === 'recording' ? '🔴 ' + seconds + ' / 60 s' : '…' }}
    </span>
    <Button
      v-if="phase === 'recording'"
      size="icon"
      :aria-label="t('chat.stopRecording')"
      :title="t('chat.stopRecording')"
      @click="stop"
    >
      <Square class="size-4 fill-current" />
    </Button>
    <Button v-if="phase === 'ready'" size="icon" :aria-label="t('chat.send')" @click="send">
      <Send class="size-4" />
    </Button>
  </div>
  <button
    v-if="failed"
    type="button"
    class="absolute bottom-full left-0 z-10 bg-background text-destructive text-xs p-2 shadow rounded"
    @click="failed = false"
  >
    {{ t('chat.voiceError') }} ×
  </button>
</template>

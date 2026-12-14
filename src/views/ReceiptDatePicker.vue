<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { parseDate, today, type DateValue } from '@internationalized/date'
import { CalendarDays, ChevronLeft, ChevronRight, RotateCw } from 'lucide-vue-next'
import {
  CalendarRoot,
  CalendarHeader,
  CalendarHeading,
  CalendarPrev,
  CalendarNext,
  CalendarGrid,
  CalendarGridHead,
  CalendarGridRow,
  CalendarHeadCell,
  CalendarGridBody,
  CalendarCell,
  CalendarCellTrigger,
  PopoverRoot,
  PopoverTrigger,
  PopoverPortal,
  PopoverContent,
} from 'radix-vue'
import Button from '@/components/ui/Button.vue'
import { useI18n } from '@/lib/i18n'

defineProps<{ loading: boolean }>()
const emit = defineEmits<{ reload: [] }>()
const day = defineModel<string>({ required: true })
const { t, locale } = useI18n()
const open = ref(false)
const current = shallowRef(today('Asia/Tashkent'))
const selected = computed(() => (day.value ? parseDate(day.value) : undefined))
const turns = ref(0)
function refresh() {
  turns.value++
  emit('reload')
}
const control = 'rounded-[10px] border-[#E5EAE8] bg-[#F6F8F7] hover:border-[#165B43]/40 hover:bg-[#F0F7F4]'
function choose(date?: DateValue | DateValue[]) {
  if (Array.isArray(date)) return
  day.value = date?.toString() ?? ''
  open.value = false
}
</script>

<template>
  <div class="flex items-center gap-1 text-[#165B43] sm:gap-2" @focusin="current = today('Asia/Tashkent')">
    <Button
      variant="ghost"
      size="icon"
      :aria-label="t('share.previous')"
      :title="t('share.previous')"
      @click="choose((selected ?? current).subtract({ days: 1 }))"
    >
      <ChevronLeft class="size-5" />
    </Button>
    <PopoverRoot v-model:open="open" @update:open="current = today('Asia/Tashkent')">
      <PopoverTrigger as-child>
        <Button
          variant="outline"
          :class="[control, 'flex-1 px-2 tabular-nums sm:px-4'].join(' ')"
          :aria-label="t('share.pick')"
        >
          <CalendarDays class="size-4" />
          {{ day ? day.replaceAll('-', '/') : t('share.pick') }}
        </Button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          :collision-padding="16"
          :side-offset="8"
          class="z-[100] max-h-[var(--radix-popover-content-available-height)] w-[calc(100vw-2rem)] max-w-[320px] overflow-auto rounded-2xl border border-[#E5EAE8] bg-white p-3.5 text-sm text-[#243B32] shadow-[0_12px_32px_-4px_rgba(15,40,30,0.12),0_4px_12px_-2px_rgba(0,0,0,0.05)]"
        >
          <CalendarRoot
            v-slot="{ grid, weekDays }"
            :locale="locale"
            :model-value="selected"
            :default-placeholder="selected ?? current"
            :max-value="current"
            :week-starts-on="1"
            weekday-format="short"
            initial-focus
            @update:model-value="choose"
          >
            <CalendarHeader class="flex items-center justify-between font-bold tabular-nums text-[#165B43]">
              <CalendarPrev class="rounded-lg p-2 hover:bg-[#F0F7F4] disabled:opacity-30">
                <ChevronLeft class="size-5" />
              </CalendarPrev>
              <CalendarHeading />
              <CalendarNext class="rounded-lg p-2 hover:bg-[#F0F7F4] disabled:opacity-30">
                <ChevronRight class="size-5" />
              </CalendarNext>
            </CalendarHeader>
            <CalendarGrid
              v-for="month in grid"
              :key="month.value.toString()"
              class="w-full table-fixed text-center tabular-nums"
            >
              <CalendarGridHead>
                <CalendarGridRow>
                  <CalendarHeadCell
                    v-for="(label, index) in weekDays"
                    :key="index"
                    class="h-8 text-xs font-normal text-slate-500"
                  >
                    {{ label }}
                  </CalendarHeadCell>
                </CalendarGridRow>
              </CalendarGridHead>
              <CalendarGridBody>
                <CalendarGridRow v-for="week in month.rows" :key="week[0].toString()">
                  <CalendarCell v-for="date in week" :key="date.toString()" :date="date" class="p-px">
                    <CalendarCellTrigger
                      :day="date"
                      :month="month.value"
                      :class="{ 'today-dot': date.compare(current) === 0 }"
                      class="relative grid h-9 w-full cursor-pointer place-items-center rounded-[8px] hover:bg-[#F0F7F4] focus-visible:ring-2 focus-visible:ring-[#165B43]/40 data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[outside-month]:text-[#C4CCC8] data-[selected]:bg-[#165B43] data-[selected]:font-semibold data-[selected]:text-white"
                    />
                  </CalendarCell>
                </CalendarGridRow>
              </CalendarGridBody>
            </CalendarGrid>
          </CalendarRoot>
          <div class="mt-2 flex justify-between border-t border-[#EEF2F0] pt-2">
            <Button size="sm" variant="ghost" class="text-slate-500" @click="choose()">{{ t('share.clear') }}</Button>
            <Button size="sm" variant="ghost" class="rounded-lg bg-[#F0F7F4] text-[#165B43]" @click="choose(current)">
              {{ t('chat.today') }}
            </Button>
          </div>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
    <Button
      variant="ghost"
      size="icon"
      :aria-label="t('share.next')"
      :title="t('share.next')"
      :disabled="!selected || selected.compare(current) >= 0"
      @click="choose(selected?.add({ days: 1 }))"
    >
      <ChevronRight class="size-5" />
    </Button>
    <Button
      variant="outline"
      size="icon"
      :class="control"
      :disabled="loading || !day"
      :aria-label="t('share.reload')"
      @click="refresh"
    >
      <RotateCw
        class="size-4 motion-safe:transition-transform motion-safe:duration-500"
        :style="{ transform: `rotate(${turns * 360}deg)` }"
      />
    </Button>
  </div>
</template>

<style scoped>
.today-dot:not([data-selected])::after {
  content: '';
  @apply absolute bottom-1 size-1 rounded-full bg-[#165B43];
}
</style>

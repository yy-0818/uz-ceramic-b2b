<script setup lang="ts">
import { usePagePull } from '@/composables/usePageRefresh'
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
const control = 'rounded-[10px] border-border bg-muted/60 hover:border-primary/40 hover:bg-accent'
function choose(date?: DateValue | DateValue[]) {
  if (Array.isArray(date)) return
  day.value = date?.toString() ?? ''
  open.value = false
}
const pullEnabled = usePagePull()
</script>

<template>
  <div class="flex items-center gap-1 text-primary sm:gap-2" @focusin="current = today('Asia/Tashkent')">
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
          class="z-[100] max-h-[var(--radix-popover-content-available-height)] w-[calc(100vw-2rem)] max-w-[320px] overflow-auto rounded-2xl border border-border bg-popover p-3.5 text-sm text-popover-foreground shadow-[var(--shadow-float)]"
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
            <CalendarHeader class="flex items-center justify-between font-bold tabular-nums text-primary">
              <CalendarPrev class="rounded-lg p-2 hover:bg-accent disabled:opacity-30">
                <ChevronLeft class="size-5" />
              </CalendarPrev>
              <CalendarHeading />
              <CalendarNext class="rounded-lg p-2 hover:bg-accent disabled:opacity-30">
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
                    class="h-8 text-xs font-normal text-muted-foreground"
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
                      class="relative grid h-9 w-full cursor-pointer place-items-center rounded-[8px] hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/40 data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[outside-month]:text-muted-foreground/60 data-[selected]:bg-primary data-[selected]:font-semibold data-[selected]:text-primary-foreground"
                    />
                  </CalendarCell>
                </CalendarGridRow>
              </CalendarGridBody>
            </CalendarGrid>
          </CalendarRoot>
          <div class="mt-2 flex justify-between border-t border-border/70 pt-2">
            <Button size="sm" variant="ghost" class="text-muted-foreground" @click="choose()">
              {{ t('share.clear') }}
            </Button>
            <Button size="sm" variant="ghost" class="rounded-lg bg-primary/10 text-primary" @click="choose(current)">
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
      v-if="!pullEnabled"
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
  @apply absolute bottom-1 size-1 rounded-full bg-primary;
}
</style>

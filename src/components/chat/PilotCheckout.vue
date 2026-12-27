<script setup lang="ts">
import { computed, ref } from 'vue'
import { supabase } from '@/lib/supabase'
import { useI18n } from '@/lib/i18n'
type Line = { model: string; shade: string; grade: number; qty: number; area?: number }
type Order = { id: string; lines: Line[]; confirmed_at: string | null }
const { locale } = useI18n()
const t = computed(
  () =>
    ({
      zh: [
        '测试订单',
        '不占库存，不扣款，不发货',
        '生成清单',
        '确认生成测试订单',
        '返回修改',
        '已确认',
        '最近订单',
        '无法处理，请重新查库存并核对数量',
        '关闭',
        '清空',
        '等级',
        '箱',
        '清单 10 分钟内有效',
      ],
      en: [
        'Test order',
        'No stock hold, payment or shipping',
        'Review',
        'Confirm test order',
        'Edit',
        'Confirmed',
        'Recent orders',
        'Check quantities and refresh stock',
        'Close',
        'Clear',
        'Grade',
        'boxes',
        'Valid for 10 minutes',
      ],
      ru: [
        'Тестовый заказ',
        'Без резерва, оплаты и отгрузки',
        'Проверить',
        'Подтвердить тестовый заказ',
        'Изменить',
        'Подтверждено',
        'Последние заказы',
        'Проверьте количество и обновите наличие',
        'Закрыть',
        'Очистить',
        'Сорт',
        'кор.',
        'Действует 10 минут',
      ],
      uz: [
        'Sinov buyurtmasi',
        'Band qilinmaydi, to‘lov va yetkazish yo‘q',
        'Tekshirish',
        'Sinov buyurtmasini tasdiqlash',
        'Tahrirlash',
        'Tasdiqlandi',
        'Oxirgi buyurtmalar',
        'Miqdor va qoldiqni tekshiring',
        'Yopish',
        'Tozalash',
        'Nav',
        'quti',
        '10 daqiqa amal qiladi',
      ],
    })[locale.value],
)
const lines = ref<Line[]>([]),
  draft = ref<Order>(),
  history = ref<Order[]>([]),
  busy = ref(false),
  failed = ref(false),
  open = ref(false)
function add(item: Line) {
  if (busy.value) return
  const line = lines.value.find((x) => x.model === item.model && x.shade === item.shade && x.grade === item.grade)
  if (line) line.qty = item.qty
  else lines.value.push(item)
  draft.value = undefined
  history.value = []
  failed.value = false
  open.value = true
}
async function prepare(item: Line) {
  if (busy.value || (draft.value && !draft.value.confirmed_at) || lines.value.length) {
    open.value = true
    return
  }
  add(item)
  await request('draft')
}
defineExpose({ add, prepare })
function edit() {
  draft.value = undefined
  failed.value = false
}
async function request(action: 'draft' | 'confirm' | 'history') {
  if (busy.value || (action === 'confirm' && !draft.value)) return
  busy.value = true
  failed.value = false
  try {
    const { data, error } = await supabase.rpc(
      'tp_tile_checkout' as never,
      {
        action_: action,
        items_: action === 'draft' ? lines.value : null,
        draft_: action === 'confirm' ? draft.value?.id : null,
      } as never,
    )
    if (error || !data) throw Error()
    if (action === 'history') {
      history.value = data as Order[]
      draft.value = undefined
    } else {
      draft.value = data as Order
      history.value = []
      if (draft.value.confirmed_at) lines.value = []
    }
    open.value = true
  } catch {
    failed.value = true
    open.value = true
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="border-t px-3 py-2 text-xs space-y-2">
    <div class="flex justify-between text-primary">
      <button @click="open = !open">{{ t[0] }} · {{ lines.length }} {{ open ? '−' : '+' }}</button>
      <button :disabled="busy" @click="request('history')">{{ t[6] }}</button>
    </div>
    <div v-if="open" class="max-h-[30dvh] overflow-auto space-y-2">
      <p>{{ t[1] }}</p>
      <p v-if="failed" role="alert" class="text-destructive">{{ t[7] }}</p>
      <div v-for="o in draft ? [draft] : history" :key="o.id" class="rounded-lg bg-primary/5 p-2">
        <strong>
          {{ o.confirmed_at ? t[5] + ' · ' + new Date(o.confirmed_at).toLocaleString() : t[12] }} ·
          {{ o.id.slice(0, 8) }}
        </strong>
        <p v-for="(x, i) in o.lines" :key="i">
          {{ x.model }} · {{ t[10] }} {{ x.grade }} · {{ x.shade }} · {{ x.qty }} {{ t[11] }} · {{ x.area }} m²
        </p>
      </div>
      <template v-if="!draft">
        <div v-for="(x, i) in lines" :key="i" class="flex items-center gap-1">
          <span class="flex-1">{{ x.model }} · {{ t[10] }} {{ x.grade }} · {{ x.shade }}</span>
          <input
            v-model.number="x.qty"
            :disabled="busy"
            type="number"
            min="1"
            class="border rounded w-16 p-1 text-base"
            :aria-label="t[11]"
          />
          {{ t[11] }}
          <button class="px-2 py-1" :disabled="busy" @click="lines.splice(i, 1)">×</button>
        </div>
        <button
          v-if="lines.length"
          :disabled="busy || lines.some((x) => !Number.isInteger(x.qty) || x.qty < 1)"
          class="rounded-lg bg-primary text-primary-foreground px-3 py-2"
          @click="request('draft')"
        >
          {{ t[2] }}
        </button>
      </template>
      <div v-else-if="!draft.confirmed_at" class="flex gap-3">
        <button :disabled="busy" @click="edit">
          {{ t[4] }}
        </button>
        <button
          :disabled="busy"
          class="rounded-lg bg-primary text-primary-foreground px-3 py-2"
          @click="request('confirm')"
        >
          {{ t[3] }}
        </button>
      </div>
    </div>
  </div>
</template>

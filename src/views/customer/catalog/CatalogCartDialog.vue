<script setup lang="ts">
import { vChange } from '@/directives/change'
import { useMediaQuery } from '@vueuse/core'
import { interactionText } from '@/lib/interactionText'
const phone = useMediaQuery('(max-width: 767px)')
import { useAuth } from '@/composables/useAuth'
import { accessible } from '@/lib/staffPermissions'
const { appUser } = useAuth()
import { shadeLabel } from '@/lib/shadeLabel'

import { computed, reactive, watch } from 'vue'
import TaskState from '@/components/ui/TaskState.vue'
import { Minus, Plus, Trash2 } from 'lucide-vue-next'
import ProductImage from '@/components/product/ProductImage.vue'
import Button from '@/components/ui/Button.vue'
import Dialog from '@/components/ui/Dialog.vue'
import { useCart, type CartItem } from '@/composables/useCart'
import type { ProductWithColors } from '@/composables/useProducts'
import { fmtBoxes, fmtM2 } from '@/lib/formatters'
import { buyerText } from '@/lib/buyerText'
import { useI18n } from '@/lib/i18n'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ products: ReadonlyMap<string, ProductWithColors> }>()
const emit = defineEmits<{ checkout: [] }>()
const { t } = useI18n()
const cart = useCart()
const hasItems = computed(() => cart.totalBoxes() > 0)
const lines = computed(() =>
  cart.items.value.map((item) => {
    const product = props.products.get(item.product_id)
    const option = product?.colors?.find(
      (color) => color.color_code === item.color_code && color.stock_level === item.stock_level,
    )
    const stock = Math.max(0, option?.boxes ?? 0)
    const requested = requestedBoxes(item)
    return { item, image: product?.image_url ?? product?.image_urls?.[0], stock, requested, short: requested - stock }
  }),
)

function malformed(item: CartItem) {
  const value = draftOf(item)
  return !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1
}
const invalidDraft = computed(() => lines.value.some(({ item }) => malformed(item)))
const shortage = computed(() => lines.value.some((line) => line.short > 0))
const boxesTotal = computed(() => lines.value.reduce((sum, line) => sum + line.requested, 0))
const areaTotal = computed(() => lines.value.reduce((sum, line) => sum + line.requested * line.item.conversion_rate, 0))
const drafts = reactive(new Map<string, string>())
function draftOf(item: CartItem) {
  return drafts.get(cart.keyOf(item)) ?? String(item.boxes)
}
function requestedBoxes(item: CartItem) {
  const input = draftOf(item)
  const boxes = Number(input)
  return /^[0-9]+$/.test(input) && Number.isSafeInteger(boxes) && boxes > 0 ? boxes : item.boxes
}
function setBoxes(item: CartItem, boxes: number) {
  drafts.delete(cart.keyOf(item))
  if (boxes > 0 && boxes !== item.boxes)
    cart.setQty(item.product_id, item.model, item.conversion_rate, boxes, item.color_code, item.stock_level)
}
function commitDrafts() {
  for (const { item, requested } of lines.value) setBoxes(item, requested)
  drafts.clear()
}
function checkout() {
  if (invalidDraft.value) return
  commitDrafts()
  if (!shortage.value) emit('checkout')
}

watch(cart.count, (count) => {
  if (!count) open.value = false
})
// 关闭抽屉时，键盘仍聚焦的数量框可能还没触发 blur。
watch(open, (value) => {
  if (value || drafts.size === 0) return
  commitDrafts()
})
</script>

<template>
  <Dialog
    v-model:open="open"
    :bottom-sheet="phone"
    :swipe-to-close="phone"
    :title="t('customer.cart.title')"
    size="lg"
    class="self-end max-md:max-h-[94%] md:self-auto"
    focus-content
  >
    <RouterLink
      v-if="appUser && accessible(appUser, '/purchase')"
      to="/purchase"
      class="flex w-fit max-sm:-mt-3 items-center min-h-11 text-primary text-sm font-semibold px-3 rounded-xl hover:bg-primary/10"
      @click="open = false"
    >
      {{ t('tradeBuy') }} ↗
    </RouterLink>
    <!-- 明细列表（可滚动） -->
    <TaskState
      v-if="!hasItems"
      kind="cart"
      :title="t('customer.cart.empty')"
      :hint="t('customer.checkout.emptyCartHint')"
    >
      <Button type="button" @click="open = false">{{ t('customer.checkout.emptyCartBack') }}</Button>
    </TaskState>
    <div v-else>
      <ul class="divide-y divide-border/70">
        <li
          v-for="{ item, image, stock, requested, short } in lines"
          :key="cart.keyOf(item)"
          class="grid grid-cols-[minmax(0,1fr)_104px_44px] items-center gap-x-2 gap-y-1 py-[7px] sm:grid-cols-[minmax(0,1fr)_auto_auto_44px] sm:gap-x-3 sm:py-3"
        >
          <div class="col-span-2 flex min-w-0 items-center gap-2.5 sm:col-span-1">
            <div class="size-11 shrink-0 overflow-hidden rounded-lg bg-muted sm:size-12">
              <ProductImage :url="image" :model="item.model" compact catalog />
            </div>
            <div class="min-w-0 [overflow-wrap:anywhere]">
              <p class="font-mono text-sm font-semibold" :title="item.model">{{ item.model }}</p>
              <p class="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                <span class="font-mono">L{{ item.stock_level }} · {{ shadeLabel(item.color_code, t) }}</span>
                <span class="tabular-nums">{{ item.conversion_rate }} {{ t('customer.checkout.m2PerBox') }}</span>
              </p>
            </div>
          </div>
          <strong v-change="requested" class="text-sm text-primary tabular-nums [overflow-wrap:anywhere] sm:text-right">
            ≈ {{ fmtM2(requested * item.conversion_rate) }}
          </strong>
          <!-- 步进器：[-] [input] [+]，中间是可直接键入的数量框 -->
          <div class="col-span-2 flex min-w-0 items-center justify-end gap-1 sm:col-span-1">
            <button
              type="button"
              class="grid h-11 w-11 place-items-center rounded-md border bg-background hover:bg-muted transition active:scale-95 disabled:opacity-40 disabled:hover:bg-background"
              :disabled="requested <= 1"
              :aria-label="t('common.decrease')"
              @click="setBoxes(item, requested - 1)"
            >
              <Minus class="h-3.5 w-3.5" />
            </button>
            <input
              type="number"
              inputmode="numeric"
              min="1"
              :aria-invalid="short > 0 || malformed(item)"
              :value="draftOf(item)"
              :aria-label="t('customer.cart.qty')"
              class="h-11 w-[60px] sm:w-20 min-w-0 rounded-md border bg-background text-center font-mono text-base font-semibold tabular-nums aria-[invalid=true]:border-destructive [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none focus:outline-none focus:ring-2 focus:ring-primary/40"
              @input="drafts.set(cart.keyOf(item), ($event.target as HTMLInputElement).value)"
              @blur="setBoxes(item, requested)"
              @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
            />
            <button
              type="button"
              class="grid h-11 w-11 place-items-center rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition active:scale-95 disabled:opacity-40"
              :disabled="requested >= stock"
              :aria-label="t('common.increase')"
              @click="setBoxes(item, requested + 1)"
            >
              <Plus class="h-3.5 w-3.5" />
            </button>
          </div>
          <!-- 移除 -->
          <button
            type="button"
            class="col-start-3 row-start-1 grid h-11 w-11 place-items-center rounded-md sm:col-start-auto sm:row-start-auto text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition active:scale-95 shrink-0"
            :aria-label="t('customer.cart.remove')"
            @click="cart.remove(item.product_id, item.color_code, item.stock_level)"
          >
            <Trash2 class="size-4" />
          </button>
          <div
            v-if="short > 0 || malformed(item)"
            class="motion-safe:animate-in motion-safe:fade-in col-span-full flex flex-wrap items-center justify-between gap-2 rounded-xl bg-destructive/5 p-2 text-sm"
          >
            <p v-if="malformed(item)" role="alert" class="text-destructive">{{ interactionText('invalid') }}</p>
            <p v-else role="alert" class="text-destructive">
              {{ t('orderingUi.available', { n: stock }) }} · {{ t('purchase.short') }} {{ fmtBoxes(short) }}
            </p>
            <Button v-if="stock && !malformed(item)" size="sm" variant="outline" @click="setBoxes(item, stock)">
              {{ t('orderingUi.useAvailable', { n: stock }) }}
            </Button>
          </div>
        </li>
      </ul>
    </div>

    <!-- 底部汇总 + 去结算 -->
    <template v-if="hasItems" #footer>
      <div class="space-y-2">
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
          <div class="flex items-baseline gap-2">
            <span class="text-muted-foreground">{{ t('customer.cart.totalBoxes') }}</span>
            <span v-change="boxesTotal" class="font-mono font-semibold">{{ boxesTotal }}</span>
          </div>
          <div class="flex items-baseline gap-2">
            <span class="text-muted-foreground">{{ t('customer.cart.totalM2') }}</span>
            <span v-change="areaTotal" class="text-base font-semibold tabular-nums">{{ fmtM2(areaTotal) }}</span>
          </div>
        </div>
        <p class="text-xs text-muted-foreground">
          {{ shortage ? buyerText('shortage') : t('customer.checkout.subAccountHint') }}
        </p>
        <Button v-if="shortage" class="h-12 w-full" @click="open = false">{{ buyerText('keep') }}</Button>
        <Button v-else :disabled="invalidDraft" class="h-12 w-full gap-2 font-semibold" @click="checkout">
          {{ t('customer.cart.checkoutBtn') }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>

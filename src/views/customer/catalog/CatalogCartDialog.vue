<script setup lang="ts">
import { useAuth } from '@/composables/useAuth'
import { accessible } from '@/lib/staffPermissions'
const { appUser } = useAuth()
import { shadeLabel } from '@/lib/shadeLabel'

import { computed, reactive, watch } from 'vue'
import { Minus, Plus, Trash2, ShoppingCart } from 'lucide-vue-next'
import ProductImage from '@/components/product/ProductImage.vue'
import Button from '@/components/ui/Button.vue'
import Dialog from '@/components/ui/Dialog.vue'
import { useCart, type CartItem } from '@/composables/useCart'
import type { ProductWithColors } from '@/composables/useProducts'
import { fmtM2 } from '@/lib/formatters'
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
    return { item, image: product?.image_url ?? product?.image_urls?.[0], stock: option?.boxes ?? 0 }
  }),
)

// 草稿与持久化购物车使用相同的商品、色号、等级复合键。
const drafts = reactive(new Map<string, string>())
function draftOf(item: CartItem) {
  return drafts.get(cart.keyOf(item)) ?? String(item.boxes)
}
function setDraft(item: CartItem, value: string) {
  const key = cart.keyOf(item)
  if (/^\d*$/.test(value)) drafts.set(key, value)
  else drafts.set(key, drafts.get(key) ?? '0')
}
function setBoxes(item: CartItem, boxes: number) {
  if (boxes === 0) cart.remove(item.product_id, item.color_code, item.stock_level)
  else cart.setQty(item.product_id, item.model, item.conversion_rate, boxes, item.color_code, item.stock_level)
}
function commitLineDraft(item: CartItem, stock: number) {
  const key = cart.keyOf(item)
  const raw = drafts.get(key)
  if (raw === undefined) return
  drafts.delete(key)
  const parsed = Number(raw)
  const boxes = Number.isFinite(parsed) ? Math.min(parsed, stock) : 0
  if (boxes !== item.boxes) setBoxes(item, boxes)
}
function adjust(item: CartItem, stock: number, delta: number) {
  commitLineDraft(item, stock)
  const current = cart.qtyOfColor(item.product_id, item.color_code, item.stock_level)
  const next = Math.max(0, current + delta)
  if (delta > 0 && next > stock) return
  setBoxes(item, next)
}

watch(cart.count, (count) => {
  if (!count) open.value = false
})
// 关闭抽屉时，键盘仍聚焦的数量框可能还没触发 blur。
watch(open, (value) => {
  if (value || drafts.size === 0) return
  for (const { item, stock } of lines.value) commitLineDraft(item, stock)
  drafts.clear()
})
</script>

<template>
  <Dialog v-model:open="open" :title="t('customer.cart.title')" size="lg" class="self-end md:self-auto" focus-content>
    <RouterLink
      v-if="appUser && accessible(appUser, '/purchase')"
      to="/purchase"
      class="inline-flex items-center min-h-11 text-primary text-sm font-semibold px-3 rounded-xl hover:bg-primary/10"
      @click="open = false"
    >
      {{ t('tradeBuy') }} ↗
    </RouterLink>
    <!-- 明细列表（可滚动） -->
    <div v-if="!hasItems" class="trade-empty" role="status">
      <ShoppingCart aria-hidden="true" />
      <p>{{ t('customer.cart.empty') }}</p>
    </div>
    <div v-else>
      <ul class="space-y-2">
        <li
          v-for="{ item, image, stock } in lines"
          :key="cart.keyOf(item)"
          class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 rounded-2xl border border-border/50 bg-card p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:p-4"
        >
          <div class="h-14 w-14 overflow-hidden rounded-xl bg-muted sm:h-16 sm:w-16">
            <ProductImage :url="image" :model="item.model" compact catalog />
          </div>
          <div class="min-w-0">
            <p class="font-mono text-sm font-semibold [overflow-wrap:anywhere]" :title="item.model">{{ item.model }}</p>
            <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
              <span class="font-mono">{{ shadeLabel(item.color_code, t) }}</span>
              · L{{ item.stock_level }}
              <span class="block tabular-nums">{{ item.conversion_rate }} {{ t('customer.checkout.m2PerBox') }}</span>
              <strong class="block text-primary tabular-nums">≈ {{ fmtM2(item.boxes * item.conversion_rate) }}</strong>
            </p>
          </div>
          <!-- 步进器：[-] [input] [+]，中间是可直接键入的数量框 -->
          <div
            class="col-span-2 col-start-2 row-start-2 flex min-w-0 items-center justify-end gap-1 sm:col-span-1 sm:col-start-auto sm:row-start-auto"
          >
            <button
              type="button"
              class="grid h-11 w-11 place-items-center rounded-md border bg-background hover:bg-muted transition active:scale-95 disabled:opacity-40 disabled:hover:bg-background"
              :disabled="draftOf(item) === '0'"
              :aria-label="t('common.decrease')"
              @click="adjust(item, stock, -1)"
            >
              <Minus class="h-3.5 w-3.5" />
            </button>
            <input
              type="number"
              inputmode="numeric"
              min="0"
              :max="stock"
              :value="draftOf(item)"
              :aria-label="t('customer.cart.qty')"
              class="h-11 w-12 min-w-0 rounded-md sm:w-16 border bg-background text-center font-mono text-base font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none focus:outline-none focus:ring-2 focus:ring-primary/40"
              @input="setDraft(item, ($event.target as HTMLInputElement).value)"
              @blur="commitLineDraft(item, stock)"
              @keydown.enter.prevent="
                commitLineDraft(item, stock)
                ;($event.target as HTMLInputElement).blur()
              "
            />
            <button
              type="button"
              class="grid h-11 w-11 place-items-center rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition active:scale-95 disabled:opacity-40"
              :disabled="Number(draftOf(item)) >= stock"
              :aria-label="t('common.increase')"
              @click="adjust(item, stock, 1)"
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
        </li>
      </ul>
    </div>

    <!-- 底部汇总 + 去结算 -->
    <template v-if="hasItems" #footer>
      <div class="space-y-3">
        <div class="flex items-center justify-between text-sm">
          <span class="text-muted-foreground">{{ t('customer.cart.totalBoxes') }}</span>
          <span class="font-mono font-semibold">{{ cart.totalBoxes() }}</span>
        </div>
        <div class="flex items-center justify-between text-sm">
          <span class="text-muted-foreground">{{ t('customer.cart.totalM2') }}</span>
          <span class="text-lg font-semibold tabular-nums">{{ fmtM2(cart.totalM2()) }}</span>
        </div>
        <p class="text-xs text-muted-foreground">{{ t('customer.checkout.subAccountHint') }}</p>
        <Button class="h-12 w-full gap-2 font-semibold" @click="emit('checkout')">
          {{ t('customer.cart.checkoutBtn') }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>

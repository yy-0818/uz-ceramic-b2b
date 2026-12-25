<script setup lang="ts">
import { useSales } from '@/views/trade/access'
import { ShoppingBag, Store } from 'lucide-vue-next'
const sales = useSales()
import { computed, watchPostEffect, ref } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { useInventoryAccess } from '@/composables/useInventoryAccess'
import { accessible } from '@/lib/staffPermissions'
import { useI18n } from '@/lib/i18n'
import { useRoute } from 'vue-router'
import { Search, Warehouse, PackagePlus, Tags, Star, Armchair, Grid2X2, Database } from 'lucide-vue-next'
import { codeOf, useWords } from './tools'
const props = defineProps<{ model?: string; category?: string; product?: string; term?: string }>()
const { appUser, account } = useAuth(),
  access = useInventoryAccess(),
  route = useRoute()
const { t } = useI18n(),
  w = useWords()
const bar = ref<HTMLElement>()
watchPostEffect(() => {
  void route.fullPath
  const current = bar.value?.querySelector<HTMLElement>('[aria-current="page"]')
  if (bar.value && current) {
    const box = bar.value.getBoundingClientRect(),
      item = current.getBoundingClientRect()
    if (item.left < box.left || item.right > box.right)
      bar.value.scrollLeft += item.left - box.left - (box.width - item.width) / 2
  }
})
const links = computed(() => {
  const u = appUser.value
  if (!u) return []
  const customer = ['customer', 'fin_customer'].includes(u.role),
    regular = customer || u.role === 'admin'
  const q = props.model || props.term || undefined
  return [
    { path: '/catalog', label: t('nav.catalog'), icon: Grid2X2, query: props.model ? { model: props.model } : {} },
    { path: '/catalog', label: w('hub'), icon: Search, query: { hub: 'find', q } },
    {
      path: '/purchase',
      label: t('tradeBuy'),
      icon: ShoppingBag,
      query: { pick: props.product },
      hide: !props.product,
    },
    {
      path: '/sales',
      label: t('tradeSell'),
      icon: Store,
      query: { pick: props.product },
      hide: !props.product || !sales.value,
    },
    { path: '/inventory', label: t('inventory.title'), icon: Warehouse, query: { q }, hide: !access?.value?.inventory },
    { path: '/receipts', label: t('share.daily'), icon: PackagePlus, query: { q }, hide: !regular },
    {
      path: '/prices',
      label: t('accountPricing.table'),
      icon: Tags,
      query: { code: codeOf(props.category || '') || undefined },
      hide: !regular || (customer && (!account.value || (!!account.value.parent_id && !account.value.can_view_prices))),
    },
    { path: '/catalog', label: w('fav'), icon: Star, query: { hub: 'fav' }, hide: !customer },
    { path: '/showroom', label: t('gallery.title'), icon: Armchair, query: { product: props.product }, hide: !regular },
    {
      path: u.role === 'guest' ? '/guest/products' : '/admin/products',
      label: t('nav.allProducts'),
      icon: Database,
      query: { q },
      hide: (regular && customer) || u.role === 'test_customer',
    },
  ].filter((x) => !x.hide && accessible(u, x.path) && (!props.model || x.path !== '/catalog' || 'hub' in x.query))
})
</script>
<template>
  <nav ref="bar" class="finder-nav" :aria-label="w('hub')">
    <RouterLink
      v-for="x in links"
      :key="x.label"
      :to="{ path: x.path, query: x.query }"
      :aria-current="
        route.path === x.path &&
        ('hub' in x.query
          ? x.query.hub === 'fav'
            ? route.query.hub === 'fav'
            : !!route.query.hub && route.query.hub !== 'fav'
          : !route.query.hub)
          ? 'page'
          : undefined
      "
    >
      <component :is="x.icon" :size="16" />
      {{ x.label }}
    </RouterLink>
  </nav>
</template>
<style scoped>
.finder-nav {
  @apply flex gap-1 overflow-x-auto border-b pb-1 shrink-0 max-w-full min-w-0;
  scrollbar-width: thin;
  overscroll-behavior-x: contain;
  scroll-snap-type: x proximity;
}
a {
  @apply shrink-0 snap-start text-muted-foreground inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm whitespace-nowrap font-medium hover:bg-muted min-h-10;
}
a:focus-visible {
  @apply outline-none ring-inset ring-2 ring-primary;
}
a[aria-current='page'] {
  @apply bg-primary/10 font-semibold text-primary hover:bg-primary/15;
}
</style>

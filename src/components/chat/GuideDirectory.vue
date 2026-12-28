<script setup lang="ts">
import { computed } from 'vue'
import { ArrowLeft, ChevronRight, Search } from 'lucide-vue-next'
import { guideMatches } from '@/lib/guideIntent'
import { guideLabels } from '@/lib/guideLabels'
import { useI18n } from '@/lib/i18n'
import type { GuideTopic } from '@/lib/guideTopics'
import type { GuideEntry } from './useAssistantGuide'

const props = defineProps<{ entries: Map<GuideTopic, GuideEntry> }>()
defineEmits<{ pick: [topic: GuideTopic]; back: [] }>()
const search = defineModel<string>({ required: true })
const { locale, t } = useI18n()
const l = computed(() => guideLabels[locale.value])
const groups: [string, GuideTopic[]][] = [
  [
    'navSupply',
    ['catalog', 'showroom', 'inventory', 'reservations', 'prices', 'receipts', 'favorites', 'recent', 'area'],
  ],
  ['navTrade', ['order', 'cart', 'orders', 'purchase', 'sales']],
  ['nav.managementSection', ['products', 'assign', 'accounts', 'children', 'staff', 'permissions', 'testCustomers']],
  ['nav.supportSection', ['workspace', 'notifications', 'settings', 'password', 'language']],
]
const results = computed(() => {
  const q = search.value.trim().toLowerCase()
  return groups
    .map(([key, topics]) => {
      const items = topics
        .map((topic) => props.entries.get(topic))
        .filter(
          (item): item is GuideEntry =>
            !!item &&
            (!q ||
              item.title.toLowerCase().includes(q) ||
              item.name.toLowerCase().includes(q) ||
              guideMatches(item.topic, q)),
        )
      return { key, items }
    })
    .filter((group) => group.items.length)
})
</script>

<template>
  <section
    data-guide-directory
    class="flex min-h-0 flex-1 flex-col"
    :aria-label="l.name"
    @keydown.esc.stop="$emit('back')"
  >
    <div class="w-full max-w-2xl mx-auto px-4 pt-2 pb-3">
      <button
        class="flex min-h-10 items-center gap-2 text-sm font-medium text-primary"
        type="button"
        @click="$emit('back')"
      >
        <ArrowLeft class="size-4" aria-hidden="true" />
        {{ l.back }}
      </button>
      <label
        class="mt-1 flex items-center gap-2 rounded-xl bg-muted px-3 focus-within:ring-2 focus-within:ring-primary"
      >
        <Search class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          v-model="search"
          type="search"
          maxlength="90"
          autocomplete="off"
          class="min-w-0 w-full bg-transparent py-2.5 text-base outline-none"
          :placeholder="l.search"
          :aria-label="l.search"
        />
      </label>
    </div>
    <div class="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-6">
      <div class="mx-auto w-full max-w-2xl space-y-4">
        <div v-for="{ key, items } in results" :key="key">
          <h3 class="mb-1.5 text-xs font-medium text-muted-foreground">{{ t(key) }}</h3>
          <div class="divide-y overflow-hidden rounded-xl border bg-card">
            <button
              v-for="entry in items"
              :key="entry.topic"
              type="button"
              :data-guide-topic="entry.topic"
              class="w-full flex items-center gap-2 px-3 py-2.5 min-h-12 text-left hover:bg-muted focus-visible:bg-muted active:bg-primary/5"
              @click="$emit('pick', entry.topic)"
            >
              <span class="flex-1 font-medium [overflow-wrap:anywhere]">{{ entry.title }}</span>
              <span
                v-if="entry.name !== entry.title"
                class="max-w-[42%] text-right text-xs text-muted-foreground [overflow-wrap:anywhere]"
              >
                {{ entry.name }}
              </span>
              <ChevronRight class="size-4 text-primary shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div v-if="!results.length" class="mt-8 text-center text-sm">
          <p role="status" class="text-muted-foreground">{{ l.empty }}</p>
          <button type="button" class="min-h-11 font-medium text-primary" @click="search = ''">{{ l.all }}</button>
        </div>
      </div>
    </div>
  </section>
</template>

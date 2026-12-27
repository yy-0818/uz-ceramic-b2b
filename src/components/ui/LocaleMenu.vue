<script setup lang="ts">
import { computed } from 'vue'
import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuPortal,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuItemIndicator,
} from 'radix-vue'
import { Globe, Check } from 'lucide-vue-next'
import { useI18n, setLocale, localeOptions, type Locale } from '@/lib/i18n'

const { locale, t } = useI18n()
const options = localeOptions
const current = computed(() => options.find((option) => option.code === locale.value) ?? options[0]!)
const pick = (value: string) => {
  if (options.some((option) => option.code === value)) setLocale(value as Locale)
}
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger
      data-locale-menu
      type="button"
      :aria-label="`${t('interfaceText.language')}: ${current.native}`"
      class="inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-xl px-2 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Globe class="h-4 w-4" />
      <span class="text-xs font-medium">{{ current.label }}</span>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        align="end"
        :side-offset="8"
        :collision-padding="12"
        class="menu-surface min-w-44 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto overscroll-contain p-1.5"
        :aria-label="t('interfaceText.language')"
      >
        <DropdownMenuRadioGroup :model-value="locale" @update:model-value="pick">
          <DropdownMenuRadioItem
            v-for="option in options"
            :key="option.code"
            :value="option.code"
            class="menu-option md:min-h-11"
          >
            <span class="w-7 font-mono text-xs opacity-70">{{ option.label }}</span>
            <span class="flex-1">{{ option.native }}</span>
            <DropdownMenuItemIndicator><Check class="h-4 w-4" /></DropdownMenuItemIndicator>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>

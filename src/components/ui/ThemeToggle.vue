<script setup lang="ts">
import { useI18n } from '@/lib/i18n'
import { Sun, Moon } from 'lucide-vue-next'
import { useTheme } from '@/composables/useTheme'

const { t } = useI18n()
const { isDark, toggle } = useTheme()
</script>

<template>
  <button
    type="button"
    class="header-action"
    :title="isDark ? t('interfaceText.light') : t('interfaceText.dark')"
    :aria-label="isDark ? t('interfaceText.light') : t('interfaceText.dark')"
    @click="toggle"
  >
    <Sun v-if="isDark" />
    <Moon v-else />
  </button>
</template>

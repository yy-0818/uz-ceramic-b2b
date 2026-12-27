<script setup lang="ts">
import { useRoute } from 'vue-router'
import { usePanelRefresh } from '@/composables/usePageRefresh'
import TilePullRefresh from './TilePullRefresh.vue'

defineProps<{ target?: HTMLElement }>()
const route = useRoute()
const pull = usePanelRefresh()
</script>

<template>
  <TilePullRefresh v-if="pull && target" :key="route.fullPath" :target="target" v-bind="pull" />
</template>

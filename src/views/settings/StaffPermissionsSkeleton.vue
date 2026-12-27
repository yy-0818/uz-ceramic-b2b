<script setup lang="ts">
import { vLoadingSurface } from '@/directives/loadingSurface'
import Skeleton from '@/components/ui/Skeleton.vue'
import { groups } from './permissionGroups'
import { useI18n } from '@/lib/i18n'

const { t } = useI18n()
</script>

<template>
  <section
    v-loading-surface
    class="rounded-xl border bg-card shadow-sm"
    role="status"
    aria-busy="true"
    :aria-label="t('common.loading')"
  >
    <div class="flex flex-wrap items-center justify-between gap-3 border-b p-4">
      <div class="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
        <Skeleton class="h-5 w-16" />
        <Skeleton class="h-11 w-full rounded-xl sm:w-72" />
      </div>
      <Skeleton class="h-5 w-44" />
    </div>
    <div class="space-y-4 p-4">
      <Skeleton class="h-5 w-80 max-w-full" />
      <div v-for="group in groups" :key="group.title">
        <Skeleton class="mb-2 h-5 w-24" />
        <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <div v-for="(key, i) in group.keys" :key="key" class="flex items-center gap-3 rounded-lg border p-3">
            <Skeleton class="size-4 rounded" />
            <Skeleton class="my-0.5 h-4" :class="['w-20', 'w-28', 'w-16'][i % 3]" />
          </div>
        </div>
      </div>
    </div>
    <div class="flex flex-wrap items-center justify-end gap-3 border-t p-4">
      <Skeleton class="mr-auto h-5 w-12" />
      <Skeleton class="h-10 w-36 max-w-full rounded-full" />
      <Skeleton class="h-10 w-24 rounded-full" />
    </div>
  </section>
</template>

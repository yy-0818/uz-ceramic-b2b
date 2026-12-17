<script setup lang="ts">
defineProps<{ title: string }>()
</script>
<template>
  <section class="collection-cover">
    <div>
      <span class="collection-mark" aria-hidden="true">TilePort / CERAMIC</span>
      <h1>{{ title }}</h1>
    </div>
    <div class="sample-stack" aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  </section>
</template>

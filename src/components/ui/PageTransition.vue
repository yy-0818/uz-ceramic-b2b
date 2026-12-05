<template>
  <!-- Keep the layout stable without transforming fixed headers or overlays. -->
  <RouterView v-slot="{ Component, route }">
    <component :is="Component" :key="route.matched[0]?.path ?? route.path" />
  </RouterView>
</template>

<template>
  <RouterView v-slot="{ Component, route }">
    <!-- Only the catalog retains UI state. Pages may render fragments, so
         navigation must not wait for a fragment's transition leave hook. -->
    <KeepAlive :include="['ProductBrowsePage']" :max="1">
      <component :is="Component" :key="route.path.startsWith('/settings/') ? '/settings' : route.path" />
    </KeepAlive>
  </RouterView>
</template>

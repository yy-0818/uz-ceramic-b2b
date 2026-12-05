<template>
  <RouterView v-slot="{ Component, route }">
    <!-- Only the catalog retains UI state. Transaction forms, order details and
         realtime chat pages always follow their normal mount/unmount lifecycle. -->
    <Transition name="content" mode="out-in">
      <KeepAlive :include="['ProductBrowsePage']" :max="1">
        <component :is="Component" :key="route.path" />
      </KeepAlive>
    </Transition>
  </RouterView>
</template>

<style scoped>
.content-enter-active,
.content-leave-active {
  transition:
    opacity 140ms ease,
    transform 140ms ease;
}
.content-enter-from {
  opacity: 0;
  transform: translateY(5px);
}
.content-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}
</style>

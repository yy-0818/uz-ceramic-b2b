<script setup lang="ts">
import { cancelConfirmations } from '@/composables/useFeedback'
import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FeedbackHost from '@/components/ui/FeedbackHost.vue'
import PageTransition from '@/components/ui/PageTransition.vue'
import { homeByRole } from '@/router/navigation'
import { useAuth } from '@/composables/useAuth'

const { authUser, appUser } = useAuth()
const route = useRoute()
const router = useRouter()
watch(() => route.fullPath, cancelConfirmations)
watch(authUser, (user, previous) => {
  if (user?.id !== previous?.id) cancelConfirmations()
  if (previous && !user && !route.meta.public) {
    void router.replace({ path: '/login', query: { redirect: route.fullPath } })
  }
})
watch(appUser, (profile) => {
  if (profile && !route.meta.public && route.meta.roles && !route.meta.roles.includes(profile.role)) {
    void router.replace(homeByRole(profile.role))
  }
})
</script>

<template>
  <!-- Identity changes also destroy every cached page instance. -->
  <PageTransition
    v-if="route.meta.public || (appUser && appUser.id === authUser?.id)"
    :key="authUser?.id ?? 'anonymous'"
  />
  <FeedbackHost />
</template>

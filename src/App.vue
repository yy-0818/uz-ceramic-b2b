<script setup lang="ts">
import { cancelConfirmations } from '@/composables/useFeedback'
import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FeedbackHost from '@/components/ui/FeedbackHost.vue'
import { useAppUpdate } from '@/composables/useAppUpdate'
import PageTransition from '@/components/ui/PageTransition.vue'
import { homeByRole } from '@/router/navigation'
import { useAuth } from '@/composables/useAuth'

useAppUpdate()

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
  <!-- Clear private page caches on identity changes; keep public auth flows mounted. -->
  <PageTransition
    v-if="route.meta.public || (appUser && appUser.id === authUser?.id)"
    :key="route.meta.public ? 'public' : (authUser?.id ?? 'anonymous')"
  />
  <FeedbackHost />
</template>

<script setup lang="ts">
import { selectCart } from '@/composables/useCart'
import { memberControl } from '@/lib/members'
import { cancelConfirmations } from '@/composables/useFeedback'
import { computed, watch } from 'vue'
import { useLiveStaffAccess } from '@/composables/useLiveStaffAccess'
import { accessible, permittedHome } from '@/lib/staffPermissions'
import { useRoute, useRouter } from 'vue-router'
import FeedbackHost from '@/components/ui/FeedbackHost.vue'
import { useAppUpdate } from '@/composables/useAppUpdate'
import { useSeason } from '@/composables/useSeason'
import PageTransition from '@/components/ui/PageTransition.vue'
import { homeByRole } from '@/router/navigation'
import { useAuth, accessRevision, ensureAuth, useSessionResume } from '@/composables/useAuth'

const { authUser, appUser, account } = useAuth()
useSessionResume()
useAppUpdate({
  async beforeReload() {
    if (authUser.value) await ensureAuth(true)
  },
})
useSeason()
useLiveStaffAccess()

watch(() => authUser.value?.id, selectCart, { immediate: true, flush: 'sync' })
watch(
  () => appUser.value,
  (user, _, cleanup) => {
    if (user?.role !== 'customer') return
    function ping() {
      if (!document.hidden && account.value && !account.value.parent_id) void memberControl('seen').catch(() => {})
    }
    const timer = window.setInterval(ping, 45000)
    const first = window.setTimeout(ping, 4000)
    document.addEventListener('visibilitychange', ping)
    cleanup(() => {
      clearTimeout(first)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', ping)
    })
  },
  { immediate: true },
)
const route = useRoute()
const router = useRouter()
watch(() => route.fullPath, cancelConfirmations)
watch(authUser, (user, previous) => {
  if (user?.id !== previous?.id) cancelConfirmations()
  if (previous && !user && !route.meta.public) {
    void router.replace({ path: '/login', query: { redirect: route.fullPath } })
  }
})
const allowed = computed(() => {
  const user = appUser.value
  return (
    route.meta.public ||
    !!(
      user &&
      user.id === authUser.value?.id &&
      (!route.meta.roles || route.meta.roles.includes(user.role)) &&
      (!route.meta.requiresSuperAdmin || user.is_super_admin || (route.name === 'settings.staff' && user.edit_staff)) &&
      accessible(user, route.path)
    )
  )
})
watch(accessRevision, () => cancelConfirmations())
watch([appUser, () => route.fullPath], ([user]) => {
  if (route.matched.length && user && !allowed.value && user.id === authUser.value?.id) {
    void router.replace(permittedHome(user, homeByRole(user.role)))
  }
})
</script>

<template>
  <PageTransition v-if="allowed" :key="route.meta.public ? 'public' : authUser?.id + '-' + accessRevision" />
  <FeedbackHost />
</template>

<script setup lang="ts">
import { useRoute } from 'vue-router'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import AccountsAdminPage from './AccountsAdminPage.vue'
import StaffManagementPage from './StaffManagementPage.vue'

const route = useRoute()
const { canManageStaff } = useAuth()
const { t } = useI18n()
</script>

<template>
  <nav v-if="canManageStaff" :aria-label="t('nav.accounts')" class="mb-4 flex flex-wrap gap-2">
    <RouterLink
      v-for="tab in [
        { path: '/admin/accounts', label: t('staff.customerAccounts') },
        { path: '/admin/staff', label: t('staff.title') },
      ]"
      :key="tab.path"
      :to="tab.path"
      class="rounded-lg border px-4 py-2 text-sm font-medium"
      :class="route.path === tab.path ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-muted'"
    >
      {{ tab.label }}
    </RouterLink>
  </nav>
  <StaffManagementPage v-if="route.name === 'admin.staff' && canManageStaff" />
  <AccountsAdminPage v-else />
</template>

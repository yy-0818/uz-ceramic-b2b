<script setup lang="ts">
import { Check, Users } from 'lucide-vue-next'
import type { Account } from '@/composables/useAccounts'
import { useI18n } from '@/lib/i18n'
import type { PickupAccount } from './useCheckoutAccounts'
import CheckoutAccountList from './CheckoutAccountList.vue'

defineProps<{
  isOnBehalf: boolean
  parents: Account[]
  parentsLoaded: boolean
  selectedParent?: Account
  subs: PickupAccount[]
  subsLoaded: boolean
}>()
const pickedParentId = defineModel<string>('pickedParentId', { required: true })
const subId = defineModel<string>('subId', { required: true })
const { t } = useI18n()
</script>

<template>
  <section class="px-5 sm:px-6 py-5 border-b">
    <div class="flex items-center gap-2 mb-3">
      <span
        class="h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-[10px] font-bold"
      >
        2
      </span>
      <Users class="h-3.5 w-3.5 text-primary" />
      <h2 class="text-sm font-semibold text-foreground">
        {{ isOnBehalf ? t('customer.checkout.accountSectionTitle') : t('customer.checkout.subAccountLabel') }}
      </h2>
      <span class="text-[10px] font-semibold text-primary uppercase tracking-wider ml-0.5">
        {{ t('customer.checkout.required') }}
      </span>
      <span
        v-if="selectedParent"
        class="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-mono font-semibold truncate max-w-[160px]"
      >
        <Check class="h-3 w-3 shrink-0" />
        {{ selectedParent.account_name }}
      </span>
    </div>

    <p class="text-[11px] text-muted-foreground leading-relaxed mb-2.5">
      {{ isOnBehalf ? t('customer.checkout.accountSectionHint') : t('customer.checkout.subAccountHint') }}
    </p>
    <div :class="{ 'grid grid-cols-1 lg:grid-cols-12 gap-3': isOnBehalf }">
      <CheckoutAccountList
        v-if="isOnBehalf"
        v-model="pickedParentId"
        kind="parent"
        :accounts="parents"
        :loaded="parentsLoaded"
        class="lg:col-span-5"
      />
      <CheckoutAccountList
        :key="pickedParentId"
        v-model="subId"
        :kind="isOnBehalf ? 'sub' : 'customer'"
        :accounts="subs"
        :loaded="subsLoaded"
        :disabled="isOnBehalf && !pickedParentId"
        :class="{ 'lg:col-span-7': isOnBehalf }"
      />
    </div>
  </section>
</template>

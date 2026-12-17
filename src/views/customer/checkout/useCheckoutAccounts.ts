import { computed, onMounted, ref, watch } from 'vue'
import { useAccounts, type Account } from '@/composables/useAccounts'
import type { useAuth } from '@/composables/useAuth'
import { notify } from '@/composables/useFeedback'
import { customerDirectory } from '@/lib/customerDirectory'
import { useI18n } from '@/lib/i18n'
import { TEST_PARENT_ID, TEST_SUB_ACCOUNT_IDS } from '@/lib/testCatalog'

export type PickupAccount = Pick<Account, 'id' | 'account_name' | 'is_main' | 'status' | 'inn' | 'ledger_customer_id'> &
  Partial<Pick<Account, 'contract_company' | 'account_type' | 'can_view_balance' | 'can_view_prices'>>

export function useCheckoutAccounts({ account, role }: Pick<ReturnType<typeof useAuth>, 'account' | 'role'>) {
  const accs = useAccounts()
  const { t } = useI18n()
  const isTestOrder = computed(() => role.value === 'test_customer')
  const isOnBehalf = computed(() => role.value === 'admin')
  const parents = ref<Account[]>([])
  const parentsLoaded = ref(false)
  const pickedParentId = ref('')
  const subs = ref<PickupAccount[]>([])
  const subsLoaded = ref(false)
  const subId = ref('')
  const selectedSub = computed(() => subs.value.find((s) => s.id === subId.value))
  const selectedParent = computed(() => parents.value.find((p) => p.id === pickedParentId.value))

  // 管理员手选父客户，普通客户使用登录账户所属的父客户。
  const parentAccountId = computed<string | null>(() => {
    if (isTestOrder.value) return TEST_PARENT_ID
    if (!isOnBehalf.value) {
      return account.value?.parent_id ?? account.value?.id ?? null
    }
    return pickedParentId.value || null
  })

  const loadSubs = async (parentId: string) => {
    try {
      const rows = await accs.fetchSubAccounts(parentId)
      if (parentAccountId.value !== parentId) return
      subs.value = rows.filter((row) => row.parent_id === parentId && row.status === 'active')
      if (account.value?.parent_id && !isOnBehalf.value)
        subId.value = subs.value.find((s) => s.id === account.value?.id)?.id ?? ''
      if (isOnBehalf.value) {
        const main = subs.value.find((sub) => sub.is_main)
        subId.value = main?.id ?? subs.value[0]?.id ?? ''
      }
    } catch (cause) {
      if (parentAccountId.value !== parentId) return
      subs.value = []
      subId.value = ''
      notify.error(cause instanceof Error ? cause.message : t('feedback.failed'))
    } finally {
      if (parentAccountId.value === parentId) subsLoaded.value = true
    }
  }

  onMounted(async () => {
    if (!isOnBehalf.value) return
    try {
      parents.value = await accs.listParents()
    } catch (cause) {
      parents.value = []
      notify.error(cause instanceof Error ? cause.message : t('feedback.failed'))
    } finally {
      parentsLoaded.value = true
    }
  })

  watch(
    parentAccountId,
    (id) => {
      subId.value = ''
      subs.value = []
      subsLoaded.value = !id
      if (isTestOrder.value) {
        subs.value = TEST_SUB_ACCOUNT_IDS.map((id, index) => ({
          id,
          account_name: t(index === 0 ? 'testCustomer.mainPickup' : 'testCustomer.branchPickup'),
          is_main: index === 0,
          status: 'active',
          inn: '',
        }))
        subsLoaded.value = true
      } else if (id) void loadSubs(id)
    },
    { immediate: true },
  )

  watch(customerDirectory, (directory) => {
    if (isTestOrder.value) return
    if (isOnBehalf.value) parents.value = directory.filter((row) => !row.parent_id && row.status === 'active')
    if (!parentAccountId.value) return
    subs.value = directory.filter((row) => row.parent_id === parentAccountId.value && row.status === 'active')
    if (subId.value && !subs.value.some((row) => row.id === subId.value)) subId.value = ''
  })

  return {
    isTestOrder,
    isOnBehalf,
    parents,
    parentsLoaded,
    pickedParentId,
    subs,
    subsLoaded,
    subId,
    parentAccountId,
    selectedParent,
    selectedSub,
  }
}

/** 流水账库存组及订单平台主账号的可见范围。 */
import { ref } from 'vue'
import { supabase } from '@/lib/supabase'

export interface StockGroup {
  code: string
  sku_count: number
}

export function useStockGroups() {
  const groups = ref<StockGroup[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)

  /** 拉所有库存组（按 code 升序） */
  const fetchAll = async (): Promise<StockGroup[]> => {
    loading.value = true
    try {
      error.value = null
      const counts = new Map<string, number>()
      let cursor = '00000000-0000-0000-0000-000000000000'
      while (true) {
        const { data, error: readError } = await supabase
          .from('products')
          .select('id,stock_group')
          .not('stock_group', 'is', null)
          .gt('id', cursor)
          .order('id')
          .limit(500)
        if (readError) throw readError
        const page = (data ?? []) as Array<{ id: string; stock_group: string }>
        if (!page.length) break
        for (const { stock_group: code } of page) {
          if (code) counts.set(code, (counts.get(code) ?? 0) + 1)
        }
        cursor = page[page.length - 1].id
      }
      groups.value = [...counts]
        .map(([code, sku_count]) => ({ code, sku_count }))
        .sort((a, b) => a.code.localeCompare(b.code))
      return groups.value
    } catch (e: any) {
      error.value = e.message ?? String(e)
      return []
    } finally {
      loading.value = false
    }
  }

  /** 当前父账号绑定的所有库存组 code（白名单） */
  const fetchAssignedForParent = async (parentId: string): Promise<string[]> => {
    const { data, error: e } = await supabase
      .from('customer_group_mappings')
      .select('customer_group')
      .eq('account_id', parentId)
      .eq('is_active', true)
    if (e) return []
    return ((data ?? []) as Array<{ customer_group: string }>).map((r) => r.customer_group)
  }

  /** 给父账号绑定白名单（库存组 codes） */
  const assignForParent = async (parentId: string, groupCodes: string[]): Promise<void> => {
    loading.value = true
    try {
      // 1. 删除该父原有映射
      await supabase.from('customer_group_mappings').delete().eq('account_id', parentId)
      // 2. 写入新映射
      if (groupCodes.length === 0) return
      const rows = groupCodes.map((code) => ({
        customer_group: code,
        account_id: parentId,
        is_active: true,
        remark: 'admin 在 AccountsAdminPage 手动分配库存组',
      }))
      const { error: e } = await (supabase.from('customer_group_mappings') as any).upsert(rows, {
        onConflict: 'customer_group,account_id',
      })
      if (e) throw e
    } finally {
      loading.value = false
    }
  }

  /**
   * 解析当前登录的用户属于哪个父账号（白名单查找）
   * 业务规则：auth.uid → users.account_id（父） → customer_group_mappings → 库存组 codes
   */
  const fetchMyAssignedGroups = async (parentId: string): Promise<string[]> => {
    return fetchAssignedForParent(parentId)
  }

  return {
    groups,
    loading,
    error,
    fetchAll,
    fetchAssignedForParent,
    assignForParent,
    fetchMyAssignedGroups,
  }
}

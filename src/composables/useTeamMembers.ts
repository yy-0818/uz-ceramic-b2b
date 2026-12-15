import { pageRead } from '@/lib/pageCache'
/**
 * useTeamMembers — 团队成员（客服/员工）加载 composable
 * 复用 StaffWorkspacePage、ChatPanel 中的 loadStaffOptions 逻辑，
 * 模块级缓存避免重复查询。
 */
import { ref } from 'vue'
import { supabase } from '@/lib/supabase'

export interface TeamMember {
  id: string
  full_name: string | null
  role: string
}

const members = ref<TeamMember[]>([])
const loading = ref(false)
let version = 0
export function resetTeamMembers() {
  version++
  members.value = []
  loading.value = false
}

export function useTeamMembers() {
  const load = async () => {
    const request = ++version
    loading.value = true
    try {
      const data = await pageRead('staff:team', 120000, async () => {
        const result = await supabase.rpc('list_chat_team')
        if (result.error) throw result.error
        return result.data
      })
      if (request === version) members.value = (data ?? []) as TeamMember[]
    } catch {
      // A temporary error should not clear an open conversation's member list.
    } finally {
      if (request === version) loading.value = false
    }
  }

  return { members, loading, load }
}

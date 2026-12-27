import { supabase } from './supabase'
type State = {
  allowed?: boolean
  waiting?: boolean
  reply?: string
  spent?: number
  calls?: number
  pilots?: Array<{ id: string; enabled: boolean; name: string; question?: string }>
}
export async function pilotAccess(action = 'status', message = '', target?: string): Promise<State> {
  const { data, error } = await supabase.rpc(
    'tp_ai_access' as never,
    { action_: action, message_: message, target_: target ?? null } as never,
  )
  if (error || !data) throw Error('pilot unavailable')
  return data as State
}

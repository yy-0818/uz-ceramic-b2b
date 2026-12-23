import { translate } from './i18n'
import { supabase } from './supabase'
export async function memberControl<T = unknown>(
  op: string,
  target?: string,
  member?: string,
  settings?: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await supabase.rpc('member_control' as never, { op, target, member, settings } as never)
  if (error)
    throw new Error(translate(error.message === 'MEMBER_CHANGED' ? 'interfaceText.memberChanged' : 'feedback.failed'))
  return data as T
}

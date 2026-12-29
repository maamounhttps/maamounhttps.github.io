import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

export interface Account {
  display_name: string | null
  role: 'student' | 'moderator' | 'admin'
  is_member: boolean
}

/** The argument is the user's id: another person means a new question to the database. */
export async function loadAccount(userId: string): Promise<Account> {
  if (userId === '') throw new Error('Not signed in')
  const answer = (await supabase.rpc('my_account')) as PostgrestSingleResponse<Account>
  if (answer.error) throw answer.error
  return answer.data
}

export type JoinResult = 'joined' | 'wrong_code' | 'too_many_attempts' | 'invalid_name'

export async function joinClass(code: string, displayName: string): Promise<JoinResult | 'failed'> {
  const answer = (await supabase.rpc('join_class', {
    code,
    display_name: displayName,
  })) as PostgrestSingleResponse<JoinResult>
  return answer.error ? 'failed' : answer.data
}

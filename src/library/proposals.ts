import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { academicYearOf } from './naming'

export interface ProposedSubject {
  name: string
  semester: number
}

export interface MyProposal {
  id: string
  kind: 'class' | 'subject'
  class_name: string | null
  subjects: ProposedSubject[]
  status: 'waiting' | 'approved' | 'refused'
  reason: string | null
  created_at: string
}

/** What the admin sees. */
export interface WaitingProposal {
  id: string
  kind: 'class' | 'subject'
  level: string | null
  class_name: string
  subjects: ProposedSubject[]
  message: string | null
  proposed_by: string
  created_at: string
  /** False when this person already has a class, and stays in it. */
  will_join: boolean
  /** Only for a class: the admin sends its code to this address. */
  email: string | null
}

export const LEVELS = ['L1', 'L2', 'L3', 'M1', 'M2']
export const MAX_SUBJECTS = 12

async function load<T>(name: string): Promise<T> {
  const answer = (await supabase.rpc(name)) as PostgrestSingleResponse<T | null>
  if (!answer.data) throw answer.error ?? new Error('Empty answer')
  return answer.data
}

export const loadMyProposals = () => load<MyProposal[]>('my_proposals')
export const loadWaitingProposals = () => load<WaitingProposal[]>('admin_proposals')

export type ProposalProblem = 'exists' | 'tooMany' | 'invalid' | 'changed' | 'failed'

const PROBLEMS: Record<string, ProposalProblem> = {
  DF003: 'changed',
  DF009: 'exists',
  DF010: 'tooMany',
  '23514': 'invalid',
}

/** Calls one database function. Returns null if it worked. */
async function call(
  name: string,
  values: Record<string, unknown>,
): Promise<ProposalProblem | null> {
  const { error } = await supabase.rpc(name, values)
  return error ? (PROBLEMS[error.code] ?? 'failed') : null
}

/** An empty line of the form is not a subject. */
export const filledIn = (subjects: ProposedSubject[]) =>
  subjects.filter((subject) => subject.name.trim() !== '')

export const proposeClass = (proposal: {
  className: string
  level: string
  displayName: string
  subjects: ProposedSubject[]
  message: string
}) =>
  call('propose_class', {
    class_name: proposal.className,
    level: proposal.level,
    display_name: proposal.displayName,
    subjects: filledIn(proposal.subjects),
    message: proposal.message,
  })

export const proposeSubject = (subject: ProposedSubject, message: string) =>
  call('propose_subject', { ...subject, message })

export const withdrawProposal = (id: string) => call('withdraw_proposal', { proposal_id: id })

/** A new class code works until 31 August, or the next one if that is in less than 60 days. */
export function codeDate(today: Date): string {
  const year = Number(academicYearOf(today).slice(5))
  const days = (Date.UTC(year, 7, 31) - today.getTime()) / 86_400_000
  return `${days < 60 ? year + 1 : year}-08-31`
}

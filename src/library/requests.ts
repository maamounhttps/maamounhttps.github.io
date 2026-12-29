import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { DocType } from './types'

export interface DocumentRequest {
  id: string
  subject_name: string
  subject_slug: string
  type: DocType
  number: number | null
  academic_year: string
  note: string | null
  state: 'open' | 'found' | 'closed'
  people: number
  wanted_by_me: boolean
  /** Filled in for reviewers only. */
  asked_by: string | null
  close_reason: string | null
  answer: { id: string; title: string } | null
  /** Documents that I can confirm as the right one. Only for a request without a number. */
  candidates: { id: string; title: string }[]
}

export async function loadRequests(): Promise<DocumentRequest[]> {
  const answer = (await supabase.rpc(
    'list_requests',
  )) as PostgrestSingleResponse<DocumentRequest[] | null>
  if (!answer.data) throw answer.error ?? new Error('Empty answer')
  return answer.data
}

export async function countOpenRequests(): Promise<number> {
  const answer = (await supabase.rpc('open_request_count')) as PostgrestSingleResponse<number>
  if (answer.error) throw answer.error
  return answer.data
}

export type RequestProblem = 'online' | 'tooMany' | 'changed' | 'refused' | 'failed'

const PROBLEMS: Record<string, RequestProblem> = {
  DF003: 'changed',
  DF007: 'online',
  DF008: 'tooMany',
  '42501': 'refused',
  '23514': 'refused',
}

/** Calls one database function. Returns null if it worked. */
async function call(name: string, values: Record<string, unknown>): Promise<RequestProblem | null> {
  const { error } = await supabase.rpc(name, values)
  return error ? (PROBLEMS[error.code] ?? 'failed') : null
}

export const askForDocument = (wanted: {
  subjectId: string
  type: DocType
  number: number | null
  academicYear: string
  note: string
}) =>
  call('ask_for_document', {
    subject_id: wanted.subjectId,
    type: wanted.type,
    number: wanted.number,
    academic_year: wanted.academicYear,
    note: wanted.note,
  })

export const wantDocument = (requestId: string, wanted: boolean) =>
  call('want_document', { request_id: requestId, wanted })

export const confirmAnswer = (requestId: string, documentId: string) =>
  call('confirm_answer', { request_id: requestId, document_id: documentId })

export const closeRequest = (requestId: string, reason: string) =>
  call('close_request', { request_id: requestId, reason })

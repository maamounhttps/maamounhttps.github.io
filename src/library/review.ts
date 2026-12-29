import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { DocType, Status } from './types'

export const REPORT_REASONS = [
  'wrong_details',
  'unreadable',
  'duplicate',
  'no_permission',
  'personal_info',
  'other',
] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

export interface QueuedDocument {
  id: string
  title: string
  type: DocType
  number: number | null
  academic_year: string
  subject_name: string
  sender: string | null
  submitted_at: string
  is_new_version: boolean
}

export interface OpenReport {
  id: string
  document_id: string
  title: string
  subject_name: string
  document_status: Status
  reason: ReportReason
  details: string | null
  reporter: string | null
  created_at: string
  can_decide: boolean
}

export interface ReviewQueue {
  documents: QueuedDocument[]
  reports: OpenReport[]
}

export type ReviewAction =
  | 'approve'
  | 'request_changes'
  | 'reject'
  | 'archive'
  | 'hide'
  | 'restore'
  | 'keep'
  | 'reopen'

export interface ReviewDetails {
  sender: string | null
  can_decide: boolean
  duplicates: {
    id: string
    title: string
    status: Status
    version: number
    same_file: boolean
    is_replaced: boolean
  }[]
  rejections: { id: string; title: string; reason: string | null; date: string }[]
  history: {
    id: number
    action: ReviewAction
    reason: string | null
    date: string
    actor: string | null
    automatic: boolean
  }[]
}

/** Everything that waits for a reviewer. The database refuses other people. */
export async function loadReviewQueue(): Promise<ReviewQueue> {
  const answer = (await supabase.rpc('review_queue')) as PostgrestSingleResponse<ReviewQueue | null>
  if (!answer.data) throw answer.error ?? new Error('Empty answer')
  return answer.data
}

export async function loadReviewDetails(id: string): Promise<ReviewDetails> {
  const answer = (await supabase.rpc('review_details', {
    document_id: id,
  })) as PostgrestSingleResponse<ReviewDetails | null>
  if (!answer.data) throw answer.error ?? new Error('Empty answer')
  return answer.data
}

export type ReviewProblem = 'duplicate' | 'changed' | 'refused' | 'tooMany' | 'already' | 'failed'

function problemOf(code: string): ReviewProblem {
  switch (code) {
    case 'DF002':
    case '23505':
      return 'duplicate'
    case 'DF003':
      return 'changed'
    case 'DF004':
      return 'tooMany'
    case 'DF005':
      return 'already'
    case '42501':
    case '23514':
      return 'refused'
    default:
      return 'failed'
  }
}

export type Decision = 'approve' | 'request_changes' | 'reject'

/** `file_path` tells the database which file was read. Returns null if it worked. */
export async function reviewDocument(
  doc: { id: string; file_path: string },
  decision: Decision,
  reason: string,
): Promise<ReviewProblem | null> {
  const { error } = await supabase.rpc('review_document', {
    document_id: doc.id,
    seen_file_path: doc.file_path,
    decision,
    reason: decision === 'approve' ? null : reason,
  })
  return error ? problemOf(error.code) : null
}

export async function handleReport(
  reportId: string,
  decision: 'keep' | 'remove',
  reason: string,
): Promise<ReviewProblem | null> {
  const { error } = await supabase.rpc('handle_report', {
    report_id: reportId,
    decision,
    reason: decision === 'keep' ? null : reason,
  })
  return error ? problemOf(error.code) : null
}

export async function reportDocument(
  documentId: string,
  reason: ReportReason,
  details: string,
): Promise<{ hidden: boolean } | { problem: ReviewProblem }> {
  const answer = (await supabase.rpc('report_document', {
    document_id: documentId,
    reason,
    details,
  })) as PostgrestSingleResponse<boolean>
  return answer.error ? { problem: problemOf(answer.error.code) } : { hidden: answer.data }
}

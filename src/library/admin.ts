import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { ProposedSubject } from './proposals'
import { plainText } from './search'
import type { Status } from './types'

export interface AdminSubject {
  id: string
  semester: number
  name: string
  file_code: string
  hidden: boolean
  documents: number
}

export interface Member {
  id: string
  display_name: string
  role: 'student' | 'moderator' | 'admin'
  joined_at: string
}

export interface FinishedDocument {
  id: string
  title: string
  subject_name: string
  status: Extract<Status, 'rejected' | 'archived' | 'hidden'>
  version: number
  reason: string | null
  file_path: string
  bytes: number
}

export interface AdminOverview {
  /** The class that "subjects", "members" and the code belong to. */
  class_id: string
  classes: { id: string; name: string; level: string }[]
  subjects: AdminSubject[]
  code_expires_at: string | null
  members: Member[]
  storage: { status: Status | 'unused'; files: number; bytes: number }[]
  finished: FinishedDocument[]
}

/** The free plan: 1 GB for files. */
export const STORAGE_LIMIT = 1_000_000_000

/** Without a class: the first class of the admin. */
export async function loadAdminOverview(classId = ''): Promise<AdminOverview> {
  const answer = (await supabase.rpc(
    'admin_overview',
    classId ? { class_id: classId } : {},
  )) as PostgrestSingleResponse<AdminOverview | null>
  if (!answer.data) throw answer.error ?? new Error('Empty answer')
  return answer.data
}

export type AdminProblem =
  | 'invalid'
  | 'notEmpty'
  | 'exists'
  | 'classExists'
  | 'refused'
  | 'changed'
  | 'duplicate'
  | 'otherVersion'
  | 'fileGone'
  | 'failed'

const PROBLEMS: Record<string, AdminProblem> = {
  '23514': 'invalid',
  '23503': 'notEmpty',
  '23001': 'notEmpty',
  '23505': 'exists',
  '42501': 'refused',
  DF002: 'duplicate',
  DF003: 'changed',
  DF006: 'otherVersion',
  DF009: 'classExists',
  P0002: 'fileGone',
}

/** Calls one database function. Returns null if it worked. */
async function call(name: string, values: Record<string, unknown>): Promise<AdminProblem | null> {
  const { error } = await supabase.rpc(name, values)
  return error ? (PROBLEMS[error.code] ?? 'failed') : null
}

/** "Systèmes d'exploitation" becomes "systemes-d-exploitation": the subject's address. */
export function slugOf(name: string): string {
  return plainText(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/** Used in download names: letters and digits only, 20 at most. */
export function fileCodeOf(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 20)
}

/** The address and the download code of a new subject. Arabic letters give neither. */
function codesOf(name: string) {
  const [random = 0] = crypto.getRandomValues(new Uint32Array(1))
  return {
    slug: slugOf(name) || `matiere-${random.toString(36)}`,
    file_code: fileCodeOf(name) || 'Matiere',
  }
}

export function saveSubject(subject: {
  id: string | null
  classId: string
  name: string
  file_code: string
  semester: number
  hidden: boolean
}) {
  return call('admin_save_subject', {
    subject_id: subject.id,
    name: subject.name,
    slug: codesOf(subject.name).slug,
    file_code: subject.file_code || codesOf(subject.name).file_code,
    class_id: subject.classId,
    semester: subject.semester,
    hidden: subject.hidden,
  })
}

export const orderSubjects = (ids: string[]) => call('admin_order_subjects', { subject_ids: ids })

export const deleteSubject = (id: string) => call('admin_delete_subject', { subject_id: id })

export const setClassCode = (code: string, expiresOn: string, classId: string) =>
  call('admin_set_class_code', { code, expires_on: expiresOn, class_id: classId })

export const setModerator = (memberId: string, isModerator: boolean) =>
  call('admin_set_moderator', { member_id: memberId, is_moderator: isModerator })

export const removeMember = (memberId: string, classId: string) =>
  call('admin_remove_member', { member_id: memberId, class_id: classId })

export const approveClass = (
  proposalId: string,
  approved: {
    name: string
    level: string
    subjects: ProposedSubject[]
    code: string
    expiresOn: string
  },
) =>
  call('admin_approve_class', {
    proposal_id: proposalId,
    class_name: approved.name,
    level: approved.level,
    subjects: approved.subjects.map((subject) => ({ ...subject, ...codesOf(subject.name) })),
    code: approved.code,
    expires_on: approved.expiresOn,
  })

export const approveSubject = (proposalId: string, subject: ProposedSubject) =>
  call('admin_approve_subject', { proposal_id: proposalId, ...subject, ...codesOf(subject.name) })

export const refuseProposal = (proposalId: string, reason: string) =>
  call('admin_refuse_proposal', { proposal_id: proposalId, reason })

export const restoreDocument = (id: string) => call('admin_restore_document', { document_id: id })

/** Deletes only the file. Storage answers with an empty list when the rules refuse. */
export async function freeFile(path: string): Promise<AdminProblem | null> {
  const { data, error } = await supabase.storage.from('documents').remove([path])
  if (error) return 'failed'
  return data.length === 0 ? 'changed' : null
}

/** Three groups of four characters, without 0, O, 1, I and L, which look alike. */
export function newClassCode(): string {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // 31 characters
  let code = ''
  while (code.length < 12) {
    const [byte = 255] = crypto.getRandomValues(new Uint8Array(1))
    // 248 = 8 x 31. Larger values are thrown away, so every character is equally likely.
    if (byte < 248) code += letters[byte % 31]
  }
  return code.replace(/(.{4})(?=.)/g, '$1-')
}

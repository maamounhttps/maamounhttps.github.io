import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { DocumentDetails, DocumentSummary, DocType, SharingBasis, Subject } from './types'

// These functions only ask. What each person may read is decided by the database rules.

const SUBJECT_COLUMNS = 'id, semester, name, slug, file_code, hidden'

export async function loadSubjects(): Promise<Subject[]> {
  const { data, error } = await supabase
    .from('subjects')
    .select(SUBJECT_COLUMNS)
    .order('semester')
    .order('sort_order')
  if (error) throw error
  return data
}

export interface SubjectFolder {
  subject: Subject
  documents: DocumentSummary[]
}

/** A subject and its published documents, or null if it does not exist. */
export async function loadSubjectFolder(slug: string): Promise<SubjectFolder | null> {
  const found = await supabase
    .from('subjects')
    .select(SUBJECT_COLUMNS)
    .eq('slug', slug)
    .maybeSingle()
  if (found.error) throw found.error
  if (!found.data) return null
  const subject = found.data

  const { data, error } = await supabase
    .from('documents')
    .select('id, type, number, title, academic_year, has_solution')
    .eq('subject_id', subject.id)
    .eq('status', 'approved')
    .order('number', { nullsFirst: false })
    .order('title')
  if (error) throw error
  return { subject, documents: data }
}

export async function loadDocument(id: string): Promise<DocumentDetails | null> {
  const { data, error } = await supabase
    .from('documents')
    .select(
      `id, type, number, title, academic_year, has_solution, sharing_basis, version,
       file_path, file_size, page_count, submitted_at,
       subject:subjects!inner(name, slug, file_code),
       contributor:profiles!documents_uploaded_by_fkey(display_name)`,
    )
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data as DocumentDetails | null
}

/** Asks for a link that works for 60 seconds, then downloads the file with it. */
export async function fetchFile(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from('documents').createSignedUrl(path, 60)
  if (error) throw error
  const response = await fetch(data.signedUrl)
  if (!response.ok) throw new Error(`Download failed: ${response.status}`)
  return response.blob()
}

export interface NewDocument {
  subjectId: string
  type: DocType
  number: number | null
  title: string
  academicYear: string
  hasSolution: boolean
  sharingBasis: SharingBasis
}

export type PublishResult = { id: string } | { problem: 'duplicate' | 'refused' | 'failed' }

/** Admin only: sends the file, then creates the published document. */
export async function publishDocument(
  userId: string,
  file: File,
  details: { hash: string; pageCount: number },
  doc: NewDocument,
): Promise<PublishResult> {
  const path = `${userId}/${crypto.randomUUID()}.pdf`
  const files = supabase.storage.from('documents')

  // Some phones give a PDF without its type, and Storage would refuse it.
  const pdf = new Blob([file], { type: 'application/pdf' })
  const upload = await files.upload(path, pdf, { contentType: 'application/pdf', upsert: false })
  if (upload.error) return { problem: 'failed' }

  const answer = (await supabase.rpc('admin_publish_document', {
    subject_id: doc.subjectId,
    type: doc.type,
    number: doc.number,
    title: doc.title,
    academic_year: doc.academicYear,
    has_solution: doc.hasSolution,
    sharing_basis: doc.sharingBasis,
    file_path: path,
    file_hash: details.hash,
    page_count: details.pageCount,
  })) as PostgrestSingleResponse<string>
  if (!answer.error) return { id: answer.data }

  // Do not leave a file that no document uses. If the document was in fact created
  // and only the answer was lost, the database refuses this deletion.
  await files.remove([path])
  if (answer.error.code === '23505') return { problem: 'duplicate' }
  if (answer.error.code === '42501' || answer.error.code === '23514') return { problem: 'refused' }
  return { problem: 'failed' }
}

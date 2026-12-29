import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { FoundDocument } from './search'
import type { DocumentDetails, DocumentSummary, MyDocument, Subject } from './types'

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

/** Every published document, for the search. The database sends 1000 lines at a time. */
export async function loadPublished(): Promise<FoundDocument[]> {
  const pageSize = 1000
  const all: FoundDocument[] = []
  for (;;) {
    const { data, error } = await supabase
      .from('documents')
      .select(
        `id, type, number, title, academic_year, has_solution,
         subject:subjects!inner(name, slug)`,
      )
      .eq('status', 'approved')
      .order('academic_year', { ascending: false })
      .order('title')
      .order('id')
      .range(all.length, all.length + pageSize - 1)
    if (error) throw error
    all.push(...(data as unknown as FoundDocument[]))
    if (data.length < pageSize) return all
  }
}

export async function loadDocument(id: string): Promise<DocumentDetails | null> {
  const { data, error } = await supabase
    .from('documents')
    .select(
      `id, type, number, title, academic_year, has_solution, sharing_basis, version,
       status, file_path, file_size, page_count, submitted_at, uploaded_by,
       subject:subjects!inner(id, name, slug, file_code),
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

/** Everything I sent, newest first. */
export async function loadMyDocuments(): Promise<MyDocument[]> {
  const answer = (await supabase.rpc('my_documents')) as PostgrestSingleResponse<MyDocument[]>
  if (answer.error) throw answer.error
  return answer.data
}

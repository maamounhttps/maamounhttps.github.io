import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { env, supabase } from '../lib/supabase'
import { loadMyDocuments } from './api'
import type { DocType, SharingBasis } from './types'

export interface NewDocument {
  subjectId: string
  type: DocType
  number: number | null
  title: string
  academicYear: string
  hasSolution: boolean
  sharingBasis: SharingBasis
}

export type SendAction =
  | { kind: 'submit'; replacesId: string | null }
  | { kind: 'resubmit'; documentId: string; oldPath: string }
  | { kind: 'publish' } // admin only

export type SendProblem =
  | 'network'
  | 'duplicate'
  | 'refused'
  | 'tooManyPending'
  | 'tooManyFiles'
  | 'failed'

export type SendResult =
  | { id: string }
  /** `uploaded`: the file has arrived, so a retry does not need to send it again. */
  | { problem: SendProblem; uploaded?: string }

/** Sends the file, then creates the document. */
export async function sendDocument(
  userId: string,
  file: { pdf: Blob; hash: string; pageCount: number },
  doc: NewDocument,
  action: SendAction,
  options: { uploaded?: string | undefined; onProgress: (percent: number) => void },
): Promise<SendResult> {
  let path = options.uploaded
  if (!path) {
    await removeForgottenFiles(userId).catch(() => {}) // only housekeeping: never blocks sending
    path = `${userId}/${crypto.randomUUID()}.pdf`
    const problem = await upload(path, file.pdf, options.onProgress)
    if (problem) return { problem }
  }

  const answer = await createDocument(path, file, doc, action)
  if (!answer.error) {
    if (action.kind === 'resubmit') await removeFile(action.oldPath)
    return { id: answer.data }
  }

  // Perhaps the document was created and only the answer was lost. Look before trying again.
  const { data: existing, error: lookupError } = await supabase
    .from('documents')
    .select('id')
    .eq('file_path', path)
    .maybeSingle()
  if (existing) return { id: existing.id as string }
  if (lookupError || !answer.error.code) return { problem: 'network', uploaded: path }

  await removeFile(path)
  return { problem: problemOf(answer.error.code) }
}

function problemOf(code: string): SendProblem {
  switch (code) {
    case 'DF001':
      return 'tooManyPending'
    case 'DF002':
    case '23505':
      return 'duplicate'
    case '42501':
    case '23514':
      return 'refused'
    default:
      return 'failed'
  }
}

async function createDocument(
  path: string,
  file: { hash: string; pageCount: number },
  doc: NewDocument,
  action: SendAction,
) {
  const details = {
    subject_id: doc.subjectId,
    type: doc.type,
    number: doc.number,
    title: doc.title,
    academic_year: doc.academicYear,
    has_solution: doc.hasSolution,
    sharing_basis: doc.sharingBasis,
    file_path: path,
    file_hash: file.hash,
    page_count: file.pageCount,
  }
  const request =
    action.kind === 'publish'
      ? supabase.rpc('admin_publish_document', details)
      : action.kind === 'submit'
        ? supabase.rpc('submit_document', { ...details, replaces_id: action.replacesId })
        : supabase.rpc('resubmit_document', { ...details, document_id: action.documentId })
  return (await request) as PostgrestSingleResponse<string>
}

/**
 * Sends the file with XMLHttpRequest, because it reports the progress and `fetch` does not.
 * Returns null if it worked.
 */
async function upload(
  path: string,
  pdf: Blob,
  onProgress: (percent: number) => void,
): Promise<SendProblem | null> {
  const { data } = await supabase.auth.getSession()
  if (!data.session) return 'network'
  const token = data.session.access_token

  return new Promise((resolve) => {
    const request = new XMLHttpRequest()
    request.open('POST', `${env.supabaseUrl}/storage/v1/object/documents/${path}`)
    request.setRequestHeader('Authorization', `Bearer ${token}`)
    request.setRequestHeader('apikey', env.supabaseKey)
    // Always declared here: some phones give a PDF without its type.
    request.setRequestHeader('Content-Type', 'application/pdf')
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    }
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve(null)
      else if (request.status >= 500) resolve('network')
      // The path is always correct, so a refusal by the rules means that a limit is reached.
      else if (request.responseText.includes('row-level security')) resolve('tooManyFiles')
      else resolve('failed')
    }
    request.onerror = () => resolve('network')
    request.ontimeout = () => resolve('network')
    request.timeout = 10 * 60 * 1000
    request.send(pdf)
  })
}

/** The database refuses this if a document still uses the file. */
async function removeFile(path: string): Promise<void> {
  await supabase.storage.from('documents').remove([path])
}

/** Deletes my files that no document uses, for example after a lost connection. */
async function removeForgottenFiles(userId: string): Promise<void> {
  const files = supabase.storage.from('documents')
  const { data } = await files.list(userId, { limit: 100 })
  if (!data || data.length === 0) return
  const used = new Set((await loadMyDocuments()).map((doc) => doc.file_path))
  // Recent files are kept: another tab may be sending one right now.
  const oneHourAgo = Date.now() - 60 * 60 * 1000
  const forgotten = data
    .filter((file) => Date.parse(file.created_at ?? '') < oneHourAgo)
    .map((file) => `${userId}/${file.name}`)
    .filter((path) => !used.has(path))
  if (forgotten.length > 0) await files.remove(forgotten)
}

/** Cancels a document that waits for a review, then deletes its file. */
export async function withdrawDocument(doc: { id: string; file_path: string }): Promise<boolean> {
  const { error } = await supabase.rpc('withdraw_document', { document_id: doc.id })
  if (error) return false
  await removeFile(doc.file_path)
  return true
}

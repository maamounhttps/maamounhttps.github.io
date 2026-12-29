export const DOC_TYPES = ['cours', 'td', 'tp', 'examen', 'resume'] as const
export type DocType = (typeof DOC_TYPES)[number]

export const SHARING_BASES = ['own_work', 'author_permission', 'open_license'] as const
export type SharingBasis = (typeof SHARING_BASES)[number]

export interface Subject {
  id: string
  semester: number
  name: string
  slug: string
  file_code: string
  hidden: boolean
  class_name: string
  /** With the class, for the admin, who is in several classes: "ASD (GLSI2)". */
  full_name: string
}

export const STATUSES = [
  'pending',
  'needs_changes',
  'approved',
  'rejected',
  'archived',
  'hidden',
] as const
export type Status = (typeof STATUSES)[number]

/** What a list needs. */
export interface DocumentSummary {
  id: string
  type: DocType
  number: number | null
  title: string
  academic_year: string
  has_solution: boolean
}

export interface DocumentDetails extends DocumentSummary {
  sharing_basis: SharingBasis
  status: Status
  version: number
  file_path: string
  file_size: number
  page_count: number | null
  submitted_at: string
  uploaded_by: string | null
  subject: Pick<Subject, 'id' | 'name' | 'slug' | 'file_code'>
  contributor: { display_name: string } | null
}

/** A document that I sent, with the reviewer's reason. */
export interface MyDocument extends DocumentSummary {
  subject_id: string
  subject_name: string
  sharing_basis: SharingBasis
  status: Status
  version: number
  file_path: string
  review_reason: string | null
  submitted_at: string
}

export function isDocType(value: string): value is DocType {
  return (DOC_TYPES as readonly string[]).includes(value)
}

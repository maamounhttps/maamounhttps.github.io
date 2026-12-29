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
}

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
  version: number
  file_path: string
  file_size: number
  page_count: number | null
  submitted_at: string
  subject: Pick<Subject, 'name' | 'slug' | 'file_code'>
  contributor: { display_name: string } | null
}

export function isDocType(value: string): value is DocType {
  return (DOC_TYPES as readonly string[]).includes(value)
}

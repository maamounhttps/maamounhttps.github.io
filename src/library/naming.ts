import type { DocumentDetails, DocType } from './types'

const TYPE_CODES: Record<DocType, string> = {
  cours: 'Cours',
  td: 'TD',
  tp: 'TP',
  examen: 'Examen',
  resume: 'Resume',
}

type Named = Pick<
  DocumentDetails,
  'type' | 'number' | 'academic_year' | 'has_solution' | 'version'
> & { subject: { file_code: string } }

/** For example ASD_TD03_2026-2027_corrige.pdf. The title is not used: it is free text. */
export function downloadName(doc: Named): string {
  const number = doc.number === null ? '' : String(doc.number).padStart(2, '0')
  const parts = [doc.subject.file_code, TYPE_CODES[doc.type] + number, doc.academic_year]
  if (doc.has_solution) parts.push('corrige')
  if (doc.version > 1) parts.push(`v${doc.version}`)
  return parts.join('_') + '.pdf'
}

/** "2026-2027" for any day from September 2026 to August 2027. */
export function academicYearOf(date: Date): string {
  const start = date.getMonth() >= 8 ? date.getFullYear() : date.getFullYear() - 1
  return `${start}-${start + 1}`
}

/** Newest year first, each year once. */
export function yearsOf(documents: { academic_year: string }[]): string[] {
  return [...new Set(documents.map((doc) => doc.academic_year))].sort().reverse()
}

export function fileSize(bytes: number, language: string): string {
  const [value, unit] = bytes < 1_000_000 ? [bytes / 1000, 'kilobyte'] : [bytes / 1e6, 'megabyte']
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit,
    maximumFractionDigits: unit === 'megabyte' ? 1 : 0,
  }).format(value)
}

import type { DocumentSummary, DocType } from './types'

export interface SearchFilters {
  q: string
  subject: string
  type: DocType | ''
  year: string
  solution: boolean
}

export const NO_FILTERS: SearchFilters = { q: '', subject: '', type: '', year: '', solution: false }

export interface FoundDocument extends DocumentSummary {
  subject: { name: string; slug: string; full_name: string }
}

/** "Systèmes" and "SYSTEMES" become the same text: accents are split off, then removed. */
export function plainText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Every word must be in the title, the subject, or the type and number ("td 3" or "td3"). */
export function searchDocuments(documents: FoundDocument[], filters: SearchFilters) {
  const words = plainText(filters.q).split(/\s+/).filter(Boolean)
  return documents.filter((doc) => {
    if (filters.subject && doc.subject.slug !== filters.subject) return false
    if (filters.type && doc.type !== filters.type) return false
    if (filters.year && doc.academic_year !== filters.year) return false
    if (filters.solution && !doc.has_solution) return false
    const number = doc.number === null ? '' : `${doc.number} ${doc.type}${doc.number}`
    const text = plainText(`${doc.title} ${doc.subject.full_name} ${doc.type} ${number}`)
    return words.every((word) => text.includes(word))
  })
}

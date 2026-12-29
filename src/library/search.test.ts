import { expect, it } from 'vitest'
import { NO_FILTERS, searchDocuments, type FoundDocument } from './search'

const doc = (title: string, more: Partial<FoundDocument> = {}): FoundDocument => ({
  id: title,
  title,
  type: 'td',
  number: 3,
  academic_year: '2026-2027',
  has_solution: false,
  subject: {
    name: "Systèmes d'exploitation",
    full_name: "Systèmes d'exploitation",
    slug: 'systemes',
  },
  ...more,
})
const docs = [
  doc('Listes chaînées', {
    has_solution: true,
    subject: { name: 'ASD', full_name: 'ASD (GLSI2)', slug: 'asd' },
  }),
  doc('Processus'),
  doc('Résumé', { type: 'resume', number: null, academic_year: '2025-2026' }),
]
const find = (filters: Partial<typeof NO_FILTERS>) =>
  searchDocuments(docs, { ...NO_FILTERS, ...filters }).map((found) => found.title)

it('finds words with or without accents, in any order', () => {
  expect(find({ q: 'chainees LISTES' })).toEqual(['Listes chaînées'])
  expect(find({ q: 'systemes' })).toEqual(['Processus', 'Résumé'])
  expect(find({ q: 'td3 processus' })).toEqual(['Processus'])
  expect(find({ q: 'td 3 asd' })).toEqual(['Listes chaînées'])
  expect(find({ q: 'zzz' })).toEqual([])
})

it('treats special characters as text', () => {
  expect(find({ q: '.*' })).toEqual([])
})

it('combines the filters', () => {
  expect(find({})).toHaveLength(3)
  expect(find({ subject: 'systemes', type: 'td' })).toEqual(['Processus'])
  expect(find({ solution: true })).toEqual(['Listes chaînées'])
  expect(find({ year: '2025-2026', q: 'resume' })).toEqual(['Résumé'])
})

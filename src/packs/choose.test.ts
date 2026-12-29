import { expect, it } from 'vitest'
import type { DocType } from '../library/types'
import { chooseDocuments, missingFrom, totalSize } from './choose'

const doc = (id: string, type: DocType, academic_year: string) => ({
  id,
  type,
  academic_year,
  number: null,
  title: `TEST ${id}`,
  has_solution: false,
  version: 1,
  file_path: `${id}.pdf`,
  file_size: 100,
})
const all = [
  doc('a', 'examen', '2025-2026'),
  doc('b', 'td', '2026-2027'),
  doc('c', 'cours', '2026-2027'),
]
const ids = (list: { id: string }[]) => list.map((item) => item.id).join('')

it('chooses by type and year, in the order of the folders', () => {
  expect(ids(chooseDocuments(all, ['td', 'cours', 'examen'], ''))).toBe('cba')
  expect(ids(chooseDocuments(all, ['td', 'examen'], '2026-2027'))).toBe('b')
  expect(chooseDocuments(all, [], '')).toEqual([])
})

it('finds what must still be downloaded', () => {
  expect(ids(missingFrom({ documents: all, saved: ['b.pdf', 'old.pdf'] }))).toBe('ac')
  expect(totalSize(all)).toBe(300)
})

import { describe, expect, it } from 'vitest'
import { academicYearOf, downloadName, fileSize, yearsOf } from './naming'

const td = {
  type: 'td' as const,
  number: 3,
  academic_year: '2026-2027',
  has_solution: true,
  version: 1,
  subject: { file_code: 'ASD' },
}

describe('downloadName', () => {
  it('matches the example in the specification', () => {
    expect(downloadName(td)).toBe('ASD_TD03_2026-2027_corrige.pdf')
  })
  it('works without a number or a solution, and shows later versions', () => {
    expect(downloadName({ ...td, type: 'resume', number: null, has_solution: false, version: 2 })).toBe(
      'ASD_Resume_2026-2027_v2.pdf',
    )
  })
})

describe('academicYearOf', () => {
  it.each([
    [2026, 7, 31, '2025-2026'],
    [2026, 8, 1, '2026-2027'],
    [2027, 0, 15, '2026-2027'],
  ])('%i month %i day %i is %s', (year, month, day, expected) => {
    expect(academicYearOf(new Date(year, month, day))).toBe(expected)
  })
})

it('yearsOf lists each year once, newest first', () => {
  const docs = ['2024-2025', '2026-2027', '2024-2025'].map((academic_year) => ({ academic_year }))
  expect(yearsOf(docs)).toEqual(['2026-2027', '2024-2025'])
})

it('fileSize uses readable units', () => {
  expect(fileSize(250_400, 'en')).toBe('250 kB')
  expect(fileSize(2_340_000, 'en')).toBe('2.3 MB')
})

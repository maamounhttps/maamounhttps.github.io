import { expect, it, vi } from 'vitest'

vi.mock('../lib/supabase', () => ({ supabase: {} }))
const { codeDate, filledIn } = await import('./proposals')

it('a class code works until 31 August, never for less than 60 days', () => {
  expect(codeDate(new Date('2026-12-30'))).toBe('2027-08-31')
  expect(codeDate(new Date('2027-06-15'))).toBe('2027-08-31')
  expect(codeDate(new Date('2027-08-01'))).toBe('2028-08-31')
  expect(codeDate(new Date('2027-10-01'))).toBe('2028-08-31')
})

it('ignores empty lines', () => {
  const asd = { name: 'ASD', semester: 1 }
  expect(filledIn([asd, { name: '  ', semester: 2 }])).toEqual([asd])
})

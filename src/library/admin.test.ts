import { expect, it, vi } from 'vitest'

vi.mock('../lib/supabase', () => ({ supabase: {} }))
const { fileCodeOf, newClassCode, slugOf } = await import('./admin')

it('makes an address that the database accepts', () => {
  expect(slugOf("Systèmes d'exploitation 2")).toBe('systemes-d-exploitation-2')
  expect(slugOf('  Réseaux !! ')).toBe('reseaux')
})

it('makes a short code for download names', () => {
  expect(fileCodeOf('Systèmes')).toBe('Systemes')
  expect(fileCodeOf('Architecture des ordinateurs')).toBe('Architecturedesordin')
})

it('makes a class code that the database accepts', () => {
  for (let i = 0; i < 50; i++) {
    expect(newClassCode()).toMatch(/^[A-HJKMNP-Z2-9]{4}(-[A-HJKMNP-Z2-9]{4}){2}$/)
  }
})

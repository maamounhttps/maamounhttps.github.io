import { expect, it } from 'vitest'
import { findFileProblem, MAX_FILE_SIZE, sha256 } from './fileCheck'

it('accepts a file that starts like a PDF', async () => {
  expect(await findFileProblem(new Blob(['%PDF-1.7 test']))).toBeNull()
})

it('refuses empty, disguised and too big files', async () => {
  expect(await findFileProblem(new Blob([]))).toBe('empty')
  expect(await findFileProblem(new Blob(['<html>'], { type: 'application/pdf' }))).toBe('notPdf')
  expect(await findFileProblem(new Blob([new Uint8Array(MAX_FILE_SIZE + 1)]))).toBe('tooBig')
})

it('computes the standard SHA-256 of "abc"', async () => {
  expect(await sha256(new Blob(['abc']))).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
})

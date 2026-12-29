export const MAX_FILE_SIZE = 10 * 1024 * 1024

export type FileProblem = 'empty' | 'tooBig' | 'notPdf'

/** Quick checks before sending. Storage enforces the size and the declared type again. */
export async function findFileProblem(file: Blob): Promise<FileProblem | null> {
  if (file.size === 0) return 'empty'
  if (file.size > MAX_FILE_SIZE) return 'tooBig'
  // A real PDF starts with "%PDF-", whatever the name of the file is.
  if ((await file.slice(0, 5).text()) !== '%PDF-') return 'notPdf'
  return null
}

/** The SHA-256 fingerprint: two identical files always give the same 64 characters. */
export async function sha256(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

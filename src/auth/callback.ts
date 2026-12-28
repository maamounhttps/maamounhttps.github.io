/**
 * After Google, the user comes back to our site with one of these addresses:
 *   https://site/?code=...            it worked, the code must be exchanged for a session
 *   https://site/?error=...#error=... it failed or the user cancelled
 */
export type Callback = 'none' | 'code' | 'cancelled' | 'failed'

const CALLBACK_PARAMS = ['code', 'error', 'error_code', 'error_description', 'sb']

export function readCallback(href: string): Callback {
  const url = new URL(href)
  const inHash = new URLSearchParams(isRoute(url.hash) ? '' : url.hash.slice(1))
  const error = url.searchParams.get('error') ?? inHash.get('error')

  if (error === 'access_denied') return 'cancelled'
  if (error !== null) return 'failed'
  if (url.searchParams.has('code')) return 'code'
  return 'none'
}

/** The same address without the sign-in parameters. Our own routes (#/...) are kept. */
export function cleanCallbackUrl(href: string): string {
  const url = new URL(href)
  for (const name of CALLBACK_PARAMS) url.searchParams.delete(name)
  if (!isRoute(url.hash)) url.hash = ''
  return url.toString()
}

function isRoute(hash: string): boolean {
  return hash.startsWith('#/')
}

import { useSyncExternalStore } from 'react'

/**
 * Pages live after the "#", for example https://site/#/subjects.
 * The browser never sends that part to the server, so refreshing always loads index.html.
 *
 * Do not use the names code, error, error_code, error_description or access_token
 * in a route: the Supabase client also reads the part after "#" when the page opens.
 */
export type Route = { page: 'home' } | { page: 'notFound' }

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').split('?')[0] ?? ''
  const segments = path.split('/').filter((segment) => segment !== '')

  if (segments.length === 0) return { page: 'home' }
  return { page: 'notFound' }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

/** The current page. React redraws the component when the address changes. */
export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => window.location.hash))
}

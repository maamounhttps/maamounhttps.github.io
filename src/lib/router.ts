import { useSyncExternalStore } from 'react'
import type { SearchFilters } from '../library/search'
import { isDocType, type DocType } from '../library/types'

/** What a form already knows when it opens. */
export interface Prefill {
  subject?: string
  type?: DocType
  number?: string
  year?: string
}

/**
 * Pages live after the "#", for example https://site/#/s/asd/td.
 * The browser never sends that part to the server, so refreshing always loads index.html.
 *
 * Do not use the names code, error, error_code, error_description or access_token
 * in a route: the Supabase client also reads the part after "#" when the page opens.
 */
export type Route =
  | { page: 'home' }
  | { page: 'subject'; slug: string; type?: DocType; year?: string }
  | { page: 'document'; id: string }
  | ({ page: 'add' } & Prefill)
  | { page: 'wanted'; prefill: Prefill }
  | { page: 'replace'; id: string }
  | { page: 'resend'; id: string }
  | { page: 'mine' }
  | { page: 'propose' }
  | { page: 'offline'; slug: string }
  | { page: 'packs' }
  | { page: 'pack'; id: string }
  | { page: 'packDocument'; id: string; documentId: string }
  | { page: 'review' }
  | { page: 'admin' }
  | { page: 'search'; filters: SearchFilters }
  | { page: 'notFound' }

const SLUG = /^[a-z0-9-]+$/
const NUMBER = /^[1-9]\d?$/
const YEAR = /^\d{4}-\d{4}$/
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export function parseRoute(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#/, '').split('?')
  const [first, second, type, year, extra] = path.split('/').filter((segment) => segment !== '')

  if (first === undefined) return { page: 'home' }
  if (second === undefined) {
    if (first === 'add') return { page: 'add', ...parsePrefill(query) }
    if (first === 'wanted') return { page: 'wanted', prefill: parsePrefill(query) }
    if (first === 'mine') return { page: 'mine' }
    if (first === 'propose') return { page: 'propose' }
    if (first === 'packs') return { page: 'packs' }
    if (first === 'review') return { page: 'review' }
    if (first === 'admin') return { page: 'admin' }
    if (first === 'search') return parseSearch(new URLSearchParams(query))
  }
  if (second !== undefined && UUID.test(second) && type === undefined) {
    if (first === 'replace') return { page: 'replace', id: second }
    if (first === 'resend') return { page: 'resend', id: second }
  }
  if (first === 'offline' && second !== undefined && SLUG.test(second) && type === undefined) {
    return { page: 'offline', slug: second }
  }
  if (first === 'packs' && second !== undefined && UUID.test(second) && year === undefined) {
    if (type === undefined) return { page: 'pack', id: second }
    if (UUID.test(type)) return { page: 'packDocument', id: second, documentId: type }
  }
  if (first === 'd' && second !== undefined && UUID.test(second) && type === undefined) {
    return { page: 'document', id: second }
  }
  if (first === 's' && second !== undefined && SLUG.test(second) && extra === undefined) {
    if (type === undefined) return { page: 'subject', slug: second }
    if (isDocType(type)) {
      if (year === undefined) return { page: 'subject', slug: second, type }
      if (YEAR.test(year)) return { page: 'subject', slug: second, type, year }
    }
  }
  return { page: 'notFound' }
}

/** Anything strange is ignored. */
function parsePrefill(text: string): Prefill {
  const query = new URLSearchParams(text)
  const subject = query.get('subject') ?? ''
  const type = query.get('type') ?? ''
  const number = query.get('number') ?? ''
  const year = query.get('year') ?? ''
  return {
    ...(SLUG.test(subject) && { subject }),
    ...(isDocType(type) && { type }),
    ...(NUMBER.test(number) && { number }),
    ...(YEAR.test(year) && { year }),
  }
}

export function linkToAdd(prefill: Prefill): string {
  return `#/add?${new URLSearchParams({ ...prefill }).toString()}`
}

export function linkToWanted(prefill: Prefill): string {
  return `#/wanted?${new URLSearchParams({ ...prefill }).toString()}`
}

function parseSearch(query: URLSearchParams): Route {
  const subject = query.get('subject') ?? ''
  const type = query.get('type') ?? ''
  const year = query.get('year') ?? ''
  return {
    page: 'search',
    filters: {
      q: (query.get('q') ?? '').slice(0, 100),
      subject: SLUG.test(subject) ? subject : '',
      type: isDocType(type) ? type : '',
      year: YEAR.test(year) ? year : '',
      solution: query.get('solution') === '1',
    },
  }
}

export function linkToSearch(filters: SearchFilters): string {
  const query = new URLSearchParams()
  for (const name of ['q', 'subject', 'type', 'year'] as const) {
    if (filters[name]) query.set(name, filters[name])
  }
  if (filters.solution) query.set('solution', '1')
  return query.size === 0 ? '#/search' : `#/search?${query.toString()}`
}

/** Builds a link, for example linkTo('s', 'asd', 'td') gives "#/s/asd/td". */
export function linkTo(...segments: string[]): string {
  return '#/' + segments.map(encodeURIComponent).join('/')
}

/** Opens a page of the site. */
export function goTo(link: string): void {
  window.location.hash = link
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

/** The part after "#". React redraws the component when it changes. */
export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash)
}

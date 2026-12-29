import { describe, expect, it } from 'vitest'
import { linkTo, linkToAdd, linkToSearch, linkToWanted, parseRoute } from './router'
import { NO_FILTERS } from '../library/search'

const ID = '11111111-1111-4111-8111-111111111111'

describe('parseRoute', () => {
  it.each(['', '#', '#/', '#//', '#/?from=test'])('reads %j as the home page', (hash) => {
    expect(parseRoute(hash)).toEqual({ page: 'home' })
  })

  it.each([
    ['#/s/asd', { page: 'subject', slug: 'asd' }],
    ['#/s/asd/td', { page: 'subject', slug: 'asd', type: 'td' }],
    ['#/s/asd/td/2026-2027', { page: 'subject', slug: 'asd', type: 'td', year: '2026-2027' }],
    [`#/d/${ID}`, { page: 'document', id: ID }],
    ['#/add', { page: 'add' }],
    ['#/add?subject=asd&type=td', { page: 'add', subject: 'asd', type: 'td' }],
    ['#/add?subject=<b>&type=x&year=1', { page: 'add' }],
    [`#/replace/${ID}`, { page: 'replace', id: ID }],
    [`#/resend/${ID}`, { page: 'resend', id: ID }],
    ['#/mine', { page: 'mine' }],
    ['#/review', { page: 'review' }],
    ['#/admin', { page: 'admin' }],
    ['#/propose', { page: 'propose' }],
    ['#/offline/asd', { page: 'offline', slug: 'asd' }],
    ['#/packs', { page: 'packs' }],
    [`#/packs/${ID}`, { page: 'pack', id: ID }],
    [`#/packs/${ID}/${ID}`, { page: 'packDocument', id: ID, documentId: ID }],
    ['#/wanted', { page: 'wanted', prefill: {} }],
    ['#/wanted?number=0&type=x', { page: 'wanted', prefill: {} }],
    ['#/add?number=100', { page: 'add' }],
    ['#/search?subject=<b>&type=x&year=1&solution=2', { page: 'search', filters: NO_FILTERS }],
  ])('reads %s', (hash, route) => {
    expect(parseRoute(hash)).toEqual(route)
  })

  it.each([
    '#/unknown',
    '#text',
    '#/s',
    '#/s/ASD',
    '#/offline',
    '#/packs/asd',
    `#/packs/${ID}/x`,
    `#/packs/${ID}/${ID}/x`,
    '#/s/asd/other',
    '#/s/asd/td/2026',
    '#/s/asd/td/2026-2027/more',
    '#/d/123',
    `#/d/${ID}/more`,
    '#/add/more',
    '#/replace/1',
    '#/resend',
    '#/mine/more',
    '#/review/more',
  ])('reads %j as not found', (hash) => {
    expect(parseRoute(hash)).toEqual({ page: 'notFound' })
  })
})

it('linkTo builds links that parseRoute understands', () => {
  expect(linkTo()).toBe('#/')
  expect(parseRoute(linkTo('s', 'asd', 'td'))).toEqual({ page: 'subject', slug: 'asd', type: 'td' })
})

it('linkToAdd keeps the folder', () => {
  const folder = { subject: 'asd', type: 'td', year: '2026-2027' } as const
  expect(parseRoute(linkToAdd(folder))).toEqual({ page: 'add', ...folder })
})

it('linkToSearch keeps the filters, special characters included', () => {
  const filters = { q: 'c++ & é #1?', subject: 'asd', type: 'td', year: '2026-2027', solution: true } as const
  expect(parseRoute(linkToSearch(filters))).toEqual({ page: 'search', filters })
  expect(linkToSearch(NO_FILTERS)).toBe('#/search')
})

it('a request and "I have it" keep every detail', () => {
  const prefill = { subject: 'asd', type: 'td', number: '3', year: '2026-2027' } as const
  expect(parseRoute(linkToWanted(prefill))).toEqual({ page: 'wanted', prefill })
  expect(parseRoute(linkToAdd(prefill))).toEqual({ page: 'add', ...prefill })
})

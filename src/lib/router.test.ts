import { describe, expect, it } from 'vitest'
import { parseRoute } from './router'

describe('parseRoute', () => {
  it.each(['', '#', '#/', '#//', '#/?from=test'])('reads %j as the home page', (hash) => {
    expect(parseRoute(hash)).toEqual({ page: 'home' })
  })

  it.each(['#/unknown', '#/unknown/deeper', '#text'])('reads %j as not found', (hash) => {
    expect(parseRoute(hash)).toEqual({ page: 'notFound' })
  })
})

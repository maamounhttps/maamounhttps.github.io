import { describe, expect, it } from 'vitest'
import { cleanCallbackUrl, readCallback } from './callback'

const SITE = 'https://example.test/'

describe('readCallback', () => {
  it.each([
    [SITE, 'none'],
    [`${SITE}#/unknown`, 'none'],
    [`${SITE}?code=abc`, 'code'],
    [`${SITE}?error=access_denied&error_description=x`, 'cancelled'],
    [`${SITE}#error=access_denied`, 'cancelled'],
    [`${SITE}?error=server_error&error_code=unexpected_failure`, 'failed'],
    [`${SITE}?error=server_error&code=abc`, 'failed'],
  ])('reads %s as %s', (href, expected) => {
    expect(readCallback(href)).toBe(expected)
  })
})

describe('cleanCallbackUrl', () => {
  it.each([
    [`${SITE}?code=abc`, SITE],
    [`${SITE}?error=server_error&error_code=x&error_description=y#error=server_error&sb=`, SITE],
    [`${SITE}?code=abc#/page`, `${SITE}#/page`],
    [`${SITE}?keep=1&code=abc`, `${SITE}?keep=1`],
  ])('cleans %s', (href, expected) => {
    expect(cleanCallbackUrl(href)).toBe(expected)
  })
})

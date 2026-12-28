import { describe, expect, it } from 'vitest'
import { APP_NAME } from '../config'
import type { MessageKey } from './fr'
import { messages, translate } from './translate'

const keys = Object.keys(messages.fr) as MessageKey[]

function placeholders(text: string): string[] {
  return (text.match(/\{\w+\}/g) ?? []).sort()
}

describe('translations', () => {
  it('has the same keys in every language', () => {
    expect(Object.keys(messages.en).sort()).toEqual([...keys].sort())
  })

  it.each(keys)('%s is filled in and uses the same {values}', (key) => {
    expect(messages.fr[key].trim()).not.toBe('')
    expect(messages.en[key].trim()).not.toBe('')
    expect(placeholders(messages.en[key])).toEqual(placeholders(messages.fr[key]))
  })
})

describe('translate', () => {
  it('replaces the values', () => {
    expect(translate('en', 'home.signedInAs', { email: 'test@example.test' })).toBe(
      'Signed in as test@example.test',
    )
  })

  it('always knows the site name', () => {
    expect(translate('fr', 'signIn.description')).toContain(APP_NAME)
  })
})

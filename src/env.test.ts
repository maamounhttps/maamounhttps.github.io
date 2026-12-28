import { describe, expect, it } from 'vitest'
import { checkEnv } from './env'

const URL_OK = 'https://test-project.supabase.co'
const KEY_OK = 'sb_publishable_TEST-only_123'

function check(url: unknown, key: unknown) {
  return checkEnv({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key })
}

describe('checkEnv', () => {
  it('accepts a project address and a publishable key', () => {
    expect(check(URL_OK, KEY_OK)).toEqual({ supabaseUrl: URL_OK, supabaseKey: KEY_OK })
  })

  it('removes spaces and the final slash', () => {
    expect(check(` ${URL_OK}/ `, ` ${KEY_OK} `)).toEqual({
      supabaseUrl: URL_OK,
      supabaseKey: KEY_OK,
    })
  })

  it.each([undefined, '', '   '])('refuses a missing value (%j)', (value) => {
    expect(() => check(value, KEY_OK)).toThrow('VITE_SUPABASE_URL is missing')
    expect(() => check(URL_OK, value)).toThrow('VITE_SUPABASE_PUBLISHABLE_KEY is missing')
  })

  it.each(['test-project', 'http://test-project.supabase.co', `${URL_OK}/rest/v1`])(
    'refuses the address %s',
    (url) => {
      expect(() => check(url, KEY_OK)).toThrow('VITE_SUPABASE_URL')
    },
  )

  it.each(['sb_secret_TEST', 'eyJhbGciOiJIUzI1NiJ9.TEST.TEST', 'sb_publishable_'])(
    'refuses the key %s without repeating it in the message',
    (key) => {
      let message = ''
      try {
        check(URL_OK, key)
      } catch (error) {
        message = String(error)
      }
      expect(message).toContain('must start with')
      if (key !== 'sb_publishable_') expect(message).not.toContain(key)
    },
  )
})

/**
 * Checks the two Supabase values. Used twice: by vite.config.ts, so a bad value
 * stops the build, and by lib/supabase.ts, which needs the values in the browser.
 *
 * Error messages never contain the value itself: it could be a secret pasted by mistake.
 */
export interface Env {
  supabaseUrl: string
  supabaseKey: string
}

export function checkEnv(values: Record<string, unknown>): Env {
  return {
    supabaseUrl: checkUrl(values.VITE_SUPABASE_URL),
    supabaseKey: checkKey(values.VITE_SUPABASE_PUBLISHABLE_KEY),
  }
}

function checkUrl(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('VITE_SUPABASE_URL is missing. See .env.example.')
  }

  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error('VITE_SUPABASE_URL is not a valid address.')
  }

  // Only the start of the address, for example https://abcd.supabase.co
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error('VITE_SUPABASE_URL must look like https://your-project.supabase.co')
  }
  return url.origin
}

function checkKey(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY is missing. See .env.example.')
  }

  const key = value.trim()
  if (!/^sb_publishable_[\w-]+$/.test(key)) {
    throw new Error(
      'VITE_SUPABASE_PUBLISHABLE_KEY must start with "sb_publishable_". ' +
        'Never use a secret or service_role key in the website.',
    )
  }
  return key
}

import { createClient } from '@supabase/supabase-js'
import { checkEnv } from '../env'

/** The address and the public key of our Supabase project. */
export const env = checkEnv(import.meta.env)

/** The only Supabase client of the site. Every file must import this one. */
export const supabase = createClient(env.supabaseUrl, env.supabaseKey, {
  auth: {
    // PKCE: Google's answer contains a one-time code, not the session itself.
    // The code is useless without a second value that never leaves this browser.
    flowType: 'pkce',
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  },
})

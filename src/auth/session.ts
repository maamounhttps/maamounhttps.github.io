import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { cleanCallbackUrl, readCallback, type Callback } from './callback'

export type SignInProblem = 'cancelled' | 'failed' | 'network'

export type SessionState =
  | { status: 'loading' }
  | { status: 'unreachable' }
  | { status: 'signedOut'; problem: SignInProblem | null }
  | { status: 'signedIn'; userId: string; email: string }

// Read once, when the page opens, before the Supabase client cleans the address.
const callback: Callback = readCallback(window.location.href)

/** True when Google just sent the person back: that step must never be interrupted. */
export const isFinishingSignIn = callback !== 'none'

/** Finishes a sign-in if we come back from Google, otherwise finds the saved session. */
export async function loadSession(): Promise<SessionState> {
  const { error: callbackError } = await supabase.auth.initialize()
  const { data, error } = await supabase.auth.getSession()

  if (callback !== 'none') {
    window.history.replaceState(null, '', cleanCallbackUrl(window.location.href))
  }

  if (data.session) return fromSession(data.session)
  // The saved session could not be checked: this is not the same as being signed out.
  if (isAuthRetryableFetchError(error)) return { status: 'unreachable' }
  if (isAuthRetryableFetchError(callbackError)) return { status: 'signedOut', problem: 'network' }
  if (callback === 'cancelled') return { status: 'signedOut', problem: 'cancelled' }
  // Includes a code that is too old, already used, or started in another browser.
  if (callback !== 'none') return { status: 'signedOut', problem: 'failed' }
  return { status: 'signedOut', problem: null }
}

export function fromSession(session: Session | null): SessionState {
  if (!session) return { status: 'signedOut', problem: null }
  return { status: 'signedIn', userId: session.user.id, email: session.user.email ?? '' }
}

/** Sends the user to Google. Returns false if that could not start. */
export async function signInWithGoogle(): Promise<boolean> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      // Must be exactly one of the "Redirect URLs" in the Supabase dashboard.
      redirectTo: window.location.origin + import.meta.env.BASE_URL,
      // Always ask which account to use: phones and lab computers are often shared.
      queryParams: { prompt: 'select_account' },
    },
  })
  return error === null
}

/** Signs out of this device only. Returns false if the person is still signed in. */
export async function signOut(): Promise<boolean> {
  const { error } = await supabase.auth.signOut({ scope: 'local' })
  if (error === null) return true
  // Without a network, there is an error but the session can be gone from this device.
  const { data } = await supabase.auth.getSession()
  return data.session === null
}

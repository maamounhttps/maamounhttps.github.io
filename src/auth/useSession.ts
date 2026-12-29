import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fromSession, isFinishingSignIn, loadSession, type SessionState } from './session'

/** Who is signed in. Follows sign-in and sign-out, including from another tab. */
export function useSession(): SessionState {
  const [state, setState] = useState<SessionState>({ status: 'loading' })

  useEffect(() => {
    let active = true

    void loadSession().then((loaded) => {
      if (active) setState(loaded)
    })

    // Without a network, Supabase tries for about 30 seconds. That is too long to say nothing.
    // It continues behind this message: if it succeeds, the site opens.
    const timer = setTimeout(
      () => {
        if (!isFinishingSignIn) {
          setState((current) => (current.status === 'loading' ? { status: 'unreachable' } : current))
        }
      },
      navigator.onLine ? 8000 : 1000,
    )

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // loadSession already gives the first answer, with the reason if sign-in failed.
      if (event !== 'INITIAL_SESSION') setState(fromSession(session))
    })

    return () => {
      active = false
      clearTimeout(timer)
      data.subscription.unsubscribe()
    }
  }, [])

  return state
}

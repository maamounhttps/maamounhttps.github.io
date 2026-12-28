import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fromSession, loadSession, type SessionState } from './session'

/** Who is signed in. Follows sign-in and sign-out, including from another tab. */
export function useSession(): SessionState {
  const [state, setState] = useState<SessionState>({ status: 'loading' })

  useEffect(() => {
    let active = true

    void loadSession().then((loaded) => {
      if (active) setState(loaded)
    })

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // loadSession already gives the first answer, with the reason if sign-in failed.
      if (event !== 'INITIAL_SESSION') setState(fromSession(session))
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  return state
}

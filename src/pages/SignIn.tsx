import { useEffect, useState } from 'react'
import { signInWithGoogle, type SignInProblem } from '../auth/session'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { useOnline } from '../lib/online'

export function SignIn({ problem: firstProblem }: { problem: SignInProblem | null }) {
  const { t } = useI18n()
  const online = useOnline()
  const [problem, setProblem] = useState(firstProblem)
  const [busy, setBusy] = useState(false)

  // The phone's "back" button can restore this page as it was left, with the button disabled.
  useEffect(() => {
    const reset = () => setBusy(false)
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])

  async function handleSignIn() {
    setProblem(null)
    setBusy(true)
    if (!(await signInWithGoogle())) {
      setProblem('failed')
      setBusy(false)
    }
  }

  return (
    <section className="intro">
      <h1>{t('signIn.title')}</h1>
      <p>{t('signIn.description')}</p>

      {problem && (
        <StatusMessage kind="error" title={t('problem.title')} text={t(`problem.${problem}`)} />
      )}

      <button
        type="button"
        className="button"
        disabled={busy || !online}
        onClick={() => void handleSignIn()}
      >
        {busy ? t('signIn.busy') : t('signIn.button')}
      </button>
      <p className="muted">{t('signIn.membersOnly')}</p>
    </section>
  )
}

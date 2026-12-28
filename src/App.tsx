import type { SessionState } from './auth/session'
import { useSession } from './auth/useSession'
import { Layout } from './components/Layout'
import { StatusMessage } from './components/StatusMessage'
import { useI18n } from './i18n/useI18n'
import { useRoute } from './lib/router'
import { Home } from './pages/Home'
import { NotFound } from './pages/NotFound'
import { SignIn } from './pages/SignIn'

export function App() {
  const session = useSession()

  return (
    <Layout signedIn={session.status === 'signedIn'}>
      <Page session={session} />
    </Layout>
  )
}

/**
 * Chooses what to show. This is only for comfort: hiding a page protects nothing.
 * The real protection is in the database rules.
 */
function Page({ session }: { session: SessionState }) {
  const { t } = useI18n()
  const route = useRoute()

  switch (session.status) {
    case 'loading':
      return (
        <p role="status" className="muted">
          {t('loading')}
        </p>
      )
    case 'unreachable':
      return (
        <StatusMessage kind="error" title={t('unreachable.title')} text={t('unreachable.text')}>
          <button type="button" className="button" onClick={() => window.location.reload()}>
            {t('retry')}
          </button>
        </StatusMessage>
      )
    case 'signedOut':
      return <SignIn problem={session.problem} />
    case 'signedIn':
      return route.page === 'home' ? <Home email={session.email} /> : <NotFound />
  }
}

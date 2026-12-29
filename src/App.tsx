import { lazy } from 'react'
import type { SessionState } from './auth/session'
import { useSession } from './auth/useSession'
import { Layout } from './components/Layout'
import { LazyPage } from './components/LazyPage'
import { NavBar } from './components/NavBar'
import { PacksLink } from './components/PacksLink'
import { StatusMessage } from './components/StatusMessage'
import { useI18n } from './i18n/useI18n'
import { parseRoute, useHash } from './lib/router'
import { usePageStart } from './lib/usePageStart'
import { usePackSync } from './packs/packs'
import { MemberArea } from './pages/MemberArea'
import { SignIn } from './pages/SignIn'

const Packs = lazy(() => import('./pages/Packs'))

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
  const hash = useHash()
  const route = parseRoute(hash)
  const userId = session.status === 'signedIn' ? session.userId : null
  usePageStart(hash)
  usePackSync(userId)

  // The packs are on this device, so they open even when the session cannot be checked.
  // One place for both cases: a PDF stays open when the network comes back.
  const isPackPage =
    route.page === 'packs' || route.page === 'pack' || route.page === 'packDocument'
  if (isPackPage && (userId !== null || session.status === 'unreachable')) {
    return (
      <>
        {userId !== null && <NavBar page={route.page} />}
        <LazyPage key="packs">
          <Packs route={route} userId={userId} />
        </LazyPage>
      </>
    )
  }

  switch (session.status) {
    case 'loading':
      return (
        <p role="status" className="muted">
          {t('loading')}
        </p>
      )
    case 'unreachable':
      return (
        <>
          <StatusMessage kind="error" title={t('unreachable.title')} text={t('unreachable.text')}>
            <button type="button" className="button" onClick={() => window.location.reload()}>
              {t('retry')}
            </button>
          </StatusMessage>
          <PacksLink />
        </>
      )
    case 'signedOut':
      return <SignIn problem={session.problem} />
    case 'signedIn':
      return <MemberArea userId={session.userId} email={session.email} />
  }
}

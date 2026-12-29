import { lazy } from 'react'
import { loadAccount, type Account } from '../account/api'
import { LazyPage } from '../components/LazyPage'
import { LoadView } from '../components/LoadView'
import { NavBar } from '../components/NavBar'
import { PacksLink } from '../components/PacksLink'
import { parseRoute, useHash, type Route } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { DocumentPage } from './DocumentPage'
import { Home } from './Home'
import { Join } from './Join'
import { MyDocuments } from './MyDocuments'
import { NotFound } from './NotFound'
import { SubjectPage } from './SubjectPage'

// Downloaded only when they open, so that the home page starts faster on a slow phone.
const AddDocument = lazy(() => import('./AddDocument'))
const Admin = lazy(() => import('./Admin'))
const PackForm = lazy(() => import('./PackForm'))
const Propose = lazy(() => import('./Propose'))
const Review = lazy(() => import('./Review'))
const Search = lazy(() => import('./Search'))
const Wanted = lazy(() => import('./Wanted'))

/** Everything after sign-in: the class code page, then the library. */
export function MemberArea({ userId, email }: { userId: string; email: string }) {
  const { result, reload } = useLoad(loadAccount, userId)

  return (
    <>
      <LoadView result={result} reload={reload}>
        {(account) =>
          account.is_member ? (
            <Library userId={userId} role={account.role} />
          ) : (
            <Newcomer email={email} onJoined={reload} />
          )
        }
      </LoadView>
      {result.status === 'error' && <PacksLink />}
    </>
  )
}

/** Signed in, but in no class yet: enter a code, or propose a class. */
function Newcomer(props: { email: string; onJoined: () => void }) {
  const { page } = parseRoute(useHash())
  if (page !== 'propose') return <Join {...props} />
  return (
    <LazyPage>
      <Propose isMember={false} />
    </LazyPage>
  )
}

function Library({ userId, role }: { userId: string; role: Account['role'] }) {
  const hash = useHash()
  const route = parseRoute(hash)

  return (
    <>
      <NavBar page={route.page} />
      <Page userId={userId} role={role} hash={hash} route={route} />
    </>
  )
}

interface PageProps {
  userId: string
  role: Account['role']
  hash: string
  route: Route
}

function Page({ userId, role, hash, route }: PageProps) {
  // Hiding a page is only for comfort: the database checks the role itself.
  const isAdmin = role === 'admin'
  const isReviewer = isAdmin || role === 'moderator'

  switch (route.page) {
    case 'home':
      return <Home isReviewer={isReviewer} isAdmin={isAdmin} />
    case 'subject':
      return <SubjectPage {...route} />
    case 'document':
      return <DocumentPage key={route.id} id={route.id} isReviewer={isReviewer} />
    case 'add':
    case 'replace':
    case 'resend':
      // The key gives an empty form when the student opens another "add" page.
      return (
        <LazyPage key={hash}>
          <AddDocument userId={userId} isAdmin={isAdmin} route={route} />
        </LazyPage>
      )
    case 'mine':
      return <MyDocuments />
    case 'offline':
      return (
        <LazyPage key={hash}>
          <PackForm slug={route.slug} userId={userId} />
        </LazyPage>
      )
    case 'propose':
      return (
        <LazyPage key="propose">
          <Propose isMember />
        </LazyPage>
      )
    case 'review':
      if (!isReviewer) return <NotFound />
      return (
        <LazyPage key="review">
          <Review />
        </LazyPage>
      )
    case 'admin':
      if (!isAdmin) return <NotFound />
      return (
        <LazyPage key="admin">
          <Admin />
        </LazyPage>
      )
    case 'wanted':
      return (
        <LazyPage key={hash}>
          <Wanted prefill={route.prefill} isReviewer={isReviewer} />
        </LazyPage>
      )
    case 'search':
      return (
        <LazyPage key="search">
          <Search filters={route.filters} />
        </LazyPage>
      )
    // App opens the packs before asking who is signed in.
    case 'packs':
    case 'pack':
    case 'packDocument':
    case 'notFound':
      return <NotFound />
  }
}

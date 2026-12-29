import { useEffect, useRef } from 'react'
import { loadAccount } from '../account/api'
import { LoadView } from '../components/LoadView'
import { parseRoute, useHash } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { AddDocument } from './AddDocument'
import { DocumentPage } from './DocumentPage'
import { Home } from './Home'
import { Join } from './Join'
import { MyDocuments } from './MyDocuments'
import { NotFound } from './NotFound'
import { SubjectPage } from './SubjectPage'

/** Everything after sign-in: the class code page, then the library. */
export function MemberArea({ userId, email }: { userId: string; email: string }) {
  const { result, reload } = useLoad(loadAccount, userId)

  return (
    <LoadView result={result} reload={reload}>
      {(account) =>
        account.is_member ? (
          <Library userId={userId} isAdmin={account.role === 'admin'} />
        ) : (
          <Join email={email} onJoined={reload} />
        )
      }
    </LoadView>
  )
}

function Library({ userId, isAdmin }: { userId: string; isAdmin: boolean }) {
  const hash = useHash()
  const route = parseRoute(hash)

  // A new page starts at the top, and a screen reader or the Tab key starts there too.
  const previousHash = useRef(hash)
  useEffect(() => {
    if (previousHash.current === hash) return
    previousHash.current = hash
    window.scrollTo(0, 0)
    document.querySelector('main')?.focus()
  }, [hash])

  switch (route.page) {
    case 'home':
      return <Home />
    case 'subject':
      return <SubjectPage {...route} />
    case 'document':
      return <DocumentPage id={route.id} />
    case 'add':
    case 'replace':
    case 'resend':
      // The key gives an empty form when the student opens another "add" page.
      return <AddDocument key={hash} userId={userId} isAdmin={isAdmin} route={route} />
    case 'mine':
      return <MyDocuments />
    case 'notFound':
      return <NotFound />
  }
}

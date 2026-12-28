import { useRef, useState, type ReactNode } from 'react'
import { signOut } from '../auth/session'
import { APP_NAME } from '../config'
import { useI18n } from '../i18n/useI18n'
import { useOnline } from '../lib/online'
import { StatusMessage } from './StatusMessage'

/** The frame around every page: header, network and sign-out messages, footer. */
export function Layout({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const { t, language, setLanguage } = useI18n()
  const online = useOnline()
  const main = useRef<HTMLElement>(null)
  const [signOutFailed, setSignOutFailed] = useState(false)

  async function handleSignOut() {
    setSignOutFailed(false)
    setSignOutFailed(!(await signOut()))
  }

  const other = language === 'fr' ? 'en' : 'fr'

  return (
    <div className="layout">
      {/* A button, not a link: a "#main" link would change the current route. */}
      <button type="button" className="skip" onClick={() => main.current?.focus()}>
        {t('skip')}
      </button>

      <header className="header">
        <a className="brand" href="#/">
          {APP_NAME}
        </a>
        <div className="header-actions">
          <button
            type="button"
            className="button-quiet"
            lang={other}
            onClick={() => setLanguage(other)}
          >
            {t('language.switch')}
          </button>
          {signedIn && (
            <button type="button" className="button-quiet" onClick={() => void handleSignOut()}>
              {t('account.signOut')}
            </button>
          )}
        </div>
      </header>

      <main className="main" ref={main} tabIndex={-1}>
        {!online && <StatusMessage kind="info" text={t('offline')} />}
        {signedIn && signOutFailed && (
          <StatusMessage kind="error" text={t('account.signOutFailed')} />
        )}
        {children}
      </main>

      <footer className="footer">{t('footer.independent')}</footer>
    </div>
  )
}

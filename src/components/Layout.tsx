import { useRef, useState, type ReactNode } from 'react'
import { signOut } from '../auth/session'
import { APP_NAME, AUTHOR } from '../config'
import { useI18n } from '../i18n/useI18n'
import { useOnline } from '../lib/online'
import { NAV_PLACE } from './NavBar'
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
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <rect x="5" y="3" width="22" height="26" rx="3" />
            <path d="M10 3v26" />
          </svg>
          {APP_NAME}
        </a>
        {/* NavBar fills this in for members. */}
        <div id={NAV_PLACE} />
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

      <footer className="footer">
        <p>{t('footer.author', { name: AUTHOR })}</p>
        <p>{t('footer.independent')}</p>
      </footer>
    </div>
  )
}

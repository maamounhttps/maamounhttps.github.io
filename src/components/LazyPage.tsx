import { Component, Suspense, type ReactNode } from 'react'
import { useI18n } from '../i18n/useI18n'
import { StatusMessage } from './StatusMessage'

/**
 * For pages whose code is downloaded only when they open.
 * The download can fail: no network, or the site was updated since this page was opened.
 */
export function LazyPage({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  return (
    <DownloadError
      message={
        <StatusMessage kind="error" title={t('load.errorTitle')} text={t('load.pageError')}>
          <button type="button" className="button" onClick={() => window.location.reload()}>
            {t('load.reload')}
          </button>
        </StatusMessage>
      }
    >
      <Suspense
        fallback={
          <p role="status" className="muted">
            {t('loading')}
          </p>
        }
      >
        {children}
      </Suspense>
    </DownloadError>
  )
}

/** React can catch the errors of its children only with a class. */
class DownloadError extends Component<{ message: ReactNode; children: ReactNode }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    return this.state.failed ? this.props.message : this.props.children
  }
}

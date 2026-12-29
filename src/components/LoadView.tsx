import type { ReactNode } from 'react'
import { useI18n } from '../i18n/useI18n'
import type { Loaded } from '../lib/useLoad'
import { StatusMessage } from './StatusMessage'

interface Props<T> {
  result: Loaded<T>
  reload: () => void
  children: (data: T) => ReactNode
}

/** Shows "loading", an error with a retry button, or the data. */
export function LoadView<T>({ result, reload, children }: Props<T>) {
  const { t } = useI18n()

  if (result.status === 'loading') {
    return (
      <p role="status" className="muted">
        {t('loading')}
      </p>
    )
  }
  if (result.status === 'error') {
    return (
      <StatusMessage kind="error" title={t('load.errorTitle')} text={t('load.errorText')}>
        <button type="button" className="button" onClick={reload}>
          {t('retry')}
        </button>
      </StatusMessage>
    )
  }
  return children(result.data)
}

import { useState } from 'react'
import { LoadView } from '../components/LoadView'
import { StatusLabel } from '../components/StatusLabel'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { loadMyDocuments } from '../library/api'
import { withdrawDocument } from '../library/send'
import type { MyDocument } from '../library/types'

export function MyDocuments() {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadMyDocuments, '')

  return (
    <section>
      <h1>{t('mine.title')}</h1>
      <LoadView result={result} reload={reload}>
        {(documents) =>
          documents.length === 0 ? (
            <div className="empty">
              <h2>{t('mine.emptyTitle')}</h2>
              <div className="actions">
                <a className="button" href={linkTo('add')}>
                  {t('home.add')}
                </a>
              </div>
            </div>
          ) : (
            <ul className="mine">
              {documents.map((doc) => (
                <MyDocumentItem key={doc.id} doc={doc} onWithdrawn={reload} />
              ))}
            </ul>
          )
        }
      </LoadView>
    </section>
  )
}

function MyDocumentItem({ doc, onWithdrawn }: { doc: MyDocument; onWithdrawn: () => void }) {
  const { t, language } = useI18n()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const waiting = doc.status === 'pending' || doc.status === 'needs_changes'

  async function handleWithdraw() {
    // The first click asks, the second one acts.
    if (!confirming) {
      setConfirming(true)
      return
    }
    setBusy(true)
    setFailed(false)
    if (await withdrawDocument(doc)) {
      onWithdrawn()
      return
    }
    setBusy(false)
    setConfirming(false)
    setFailed(true)
  }

  return (
    <li>
      <h2>{doc.title}</h2>
      <p className="muted">
        {doc.subject_name}, {t(`type.${doc.type}`)}
        {doc.number !== null && ` ${doc.number}`}, {doc.academic_year}.{' '}
        {new Date(doc.submitted_at).toLocaleDateString(language)}
      </p>
      <StatusLabel status={doc.status} />
      {doc.status === 'hidden' && !doc.review_reason && <p>{t('mine.reported')}</p>}
      {doc.review_reason && (
        <p className="free-text">{t('mine.reason', { reason: doc.review_reason })}</p>
      )}
      {failed && <StatusMessage kind="error" text={t('mine.withdrawFailed')} />}
      <div className="mine-actions">
        <a href={linkTo('d', doc.id)}>{t('mine.open')}</a>
        {doc.status === 'needs_changes' && (
          <a href={linkTo('resend', doc.id)}>{t('mine.resend')}</a>
        )}
        {waiting && (
          <button
            type="button"
            className="button-quiet"
            disabled={busy}
            onClick={() => void handleWithdraw()}
          >
            {confirming ? t('mine.confirm') : t('mine.withdraw')}
          </button>
        )}
      </div>
    </li>
  )
}

import { useState } from 'react'
import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import {
  loadReviewDetails,
  reviewDocument,
  type Decision,
  type ReviewDetails,
  type ReviewProblem,
} from '../library/review'
import type { DocumentDetails } from '../library/types'
import { LoadView } from './LoadView'
import { MIN_REASON, ReasonField } from './ReasonField'
import { StatusMessage } from './StatusMessage'

interface Props {
  doc: DocumentDetails
  onDecided: () => void
  onReload: () => void
}

/** Shown on a document's page, to reviewers only. */
export function ReviewPanel(props: Props) {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadReviewDetails, props.doc.id)
  return (
    <section className="review">
      <h2>{t('review.title')}</h2>
      <LoadView result={result} reload={reload}>
        {(details) => (
          <>
            <Facts details={details} />
            {props.doc.status === 'pending' &&
              (details.can_decide ? (
                <Decide {...props} />
              ) : (
                <StatusMessage kind="info" text={t('review.own')} />
              ))}
          </>
        )}
      </LoadView>
    </section>
  )
}

function Facts({ details }: { details: ReviewDetails }) {
  const { t, language } = useI18n()
  const day = (date: string) => new Date(date).toLocaleDateString(language)
  return (
    <>
      <p>{t('review.sender', { name: details.sender ?? '–' })}</p>

      <h3>{t('review.duplicates')}</h3>
      {details.duplicates.length === 0 && <p className="muted">{t('review.noDuplicates')}</p>}
      <ul>
        {details.duplicates.map((other) => (
          <li key={other.id}>
            <a href={linkTo('d', other.id)}>{other.title}</a>{' '}
            {t('review.versionStatus', {
              version: String(other.version),
              status: t(`status.${other.status}`),
            })}{' '}
            {other.is_replaced && <strong>{t('review.replaced')} </strong>}
            {other.same_file && <strong>{t('review.sameFile')}</strong>}
          </li>
        ))}
      </ul>

      <h3>{t('review.rejections')}</h3>
      {details.rejections.length === 0 && <p className="muted">{t('review.noRejections')}</p>}
      <ul>
        {details.rejections.map((other) => (
          <li key={other.id}>
            <a href={linkTo('d', other.id)}>{other.title}</a>, {day(other.date)}
            {other.reason && <p className="free-text">{other.reason}</p>}
          </li>
        ))}
      </ul>

      {details.history.length > 0 && (
        <>
          <h3>{t('review.history')}</h3>
          <ul>
            {details.history.map((entry) => (
              <li key={entry.id}>
                {day(entry.date)}, {t(`action.${entry.action}`)},{' '}
                {entry.automatic ? t('review.automatic') : (entry.actor ?? '–')}
                {/* An automatic entry holds the report's code, not a text. */}
                {entry.reason && !entry.automatic && <p className="free-text">{entry.reason}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

function Decide({ doc, onDecided, onReload }: Props) {
  const { t } = useI18n()
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<ReviewProblem | 'needReason' | null>(null)

  async function decide(decision: Decision) {
    setProblem(null)
    if (decision !== 'approve' && reason.trim().length < MIN_REASON) {
      setProblem('needReason')
      return
    }
    // Rejecting is final for the student: the first click asks, the second one acts.
    if (decision === 'reject' && !confirming) {
      setConfirming(true)
      return
    }
    setBusy(true)
    const result = await reviewDocument(doc, decision, reason.trim())
    if (result === null) {
      onDecided()
      return
    }
    setBusy(false)
    setConfirming(false)
    setProblem(result)
  }

  return (
    <div>
      <h3>{t('review.decision')}</h3>
      <p className="muted">{t('review.help')}</p>
      <ReasonField value={reason} onChange={setReason} disabled={busy} />
      {problem && (
        <StatusMessage kind="error" text={t(`review.${problem}`)}>
          {problem === 'changed' && (
            <button type="button" className="button" onClick={onReload}>
              {t('review.reload')}
            </button>
          )}
        </StatusMessage>
      )}
      <div className="actions">
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void decide('approve')}
        >
          {t('review.approve')}
        </button>
        <button
          type="button"
          className="button-second"
          disabled={busy}
          onClick={() => void decide('request_changes')}
        >
          {t('review.requestChanges')}
        </button>
        <button
          type="button"
          className="button-second"
          disabled={busy}
          onClick={() => void decide('reject')}
        >
          {confirming ? t('review.confirmReject') : t('review.reject')}
        </button>
      </div>
    </div>
  )
}

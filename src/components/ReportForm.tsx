import { useState, type SubmitEvent } from 'react'
import { useI18n } from '../i18n/useI18n'
import {
  REPORT_REASONS,
  reportDocument,
  type ReportReason,
  type ReviewProblem,
} from '../library/review'
import { StatusMessage } from './StatusMessage'

/** "Report a problem", on every published document. */
export function ReportForm({ documentId }: { documentId: string }) {
  const { t } = useI18n()
  const [reason, setReason] = useState<ReportReason | ''>('')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<ReviewProblem | null>(null)
  const [sent, setSent] = useState<{ hidden: boolean } | null>(null)

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!reason) return
    setBusy(true)
    setProblem(null)
    const result = await reportDocument(documentId, reason, details)
    setBusy(false)
    if ('problem' in result) setProblem(result.problem)
    else setSent(result)
  }

  if (sent) {
    return <StatusMessage kind="info" text={sent.hidden ? t('report.hidden') : t('report.sent')} />
  }
  return (
    <details className="guide">
      <summary>{t('report.title')}</summary>
      <form onSubmit={(event) => void handleSubmit(event)}>
        <p className="muted">{t('report.help')}</p>
        <div className="field">
          <label htmlFor="report-reason">{t('report.reason')}</label>
          <select
            id="report-reason"
            required
            value={reason}
            disabled={busy}
            onChange={(event) => setReason(event.target.value as ReportReason | '')}
          >
            <option value="">{t('add.choose')}</option>
            {REPORT_REASONS.map((option) => (
              <option key={option} value={option}>
                {t(`report.${option}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="report-details">
            {reason === 'other' ? t('report.detailsNeeded') : t('report.details')}
          </label>
          <textarea
            id="report-details"
            rows={3}
            maxLength={500}
            required={reason === 'other'}
            value={details}
            disabled={busy}
            onChange={(event) => setDetails(event.target.value)}
          />
        </div>
        {problem && <StatusMessage kind="error" text={t(`review.${problem}`)} />}
        <button className="button" disabled={busy}>
          {t('report.button')}
        </button>
      </form>
    </details>
  )
}

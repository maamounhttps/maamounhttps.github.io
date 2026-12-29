import { useState } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { LoadView } from '../components/LoadView'
import { MIN_REASON, ReasonField } from '../components/ReasonField'
import { StatusLabel } from '../components/StatusLabel'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import {
  handleReport,
  loadReviewQueue,
  type OpenReport,
  type ReviewProblem,
} from '../library/review'

/** Everything that waits for a decision. For the admin and the moderators. */
export default function Review() {
  const { t, language } = useI18n()
  const { result, reload } = useLoad(loadReviewQueue, '')

  return (
    <section>
      <Breadcrumb links={[]} />
      <h1>{t('review.title')}</h1>
      <LoadView result={result} reload={reload}>
        {({ documents, reports }) => (
          <>
            <h2>{t('review.documents', { count: String(documents.length) })}</h2>
            {documents.length === 0 && <p className="muted">{t('review.noDocuments')}</p>}
            <ul className="mine">
              {documents.map((doc) => (
                <li key={doc.id}>
                  <h3>
                    <a href={linkTo('d', doc.id)}>{doc.title}</a>
                  </h3>
                  <p className="muted">
                    {doc.subject_name}, {t(`type.${doc.type}`)}
                    {doc.number !== null && ` ${doc.number}`}, {doc.academic_year}
                  </p>
                  <p>
                    {t('review.sender', { name: doc.sender ?? '–' })},{' '}
                    {new Date(doc.submitted_at).toLocaleDateString(language)}
                  </p>
                  {doc.is_new_version && <p>{t('review.newVersion')}</p>}
                </li>
              ))}
            </ul>

            <h2>{t('review.reports', { count: String(reports.length) })}</h2>
            {reports.length === 0 && <p className="muted">{t('review.noReports')}</p>}
            <ul className="mine">
              {reports.map((report) => (
                <ReportItem key={report.id} report={report} onHandled={reload} />
              ))}
            </ul>
          </>
        )}
      </LoadView>
    </section>
  )
}

function ReportItem({ report, onHandled }: { report: OpenReport; onHandled: () => void }) {
  const { t, language } = useI18n()
  const [removing, setRemoving] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<ReviewProblem | 'needReason' | null>(null)

  async function decide(decision: 'keep' | 'remove') {
    setProblem(null)
    if (decision === 'remove') {
      // The first click opens the reason, the second one removes.
      if (!removing) {
        setRemoving(true)
        return
      }
      if (reason.trim().length < MIN_REASON) {
        setProblem('needReason')
        return
      }
    }
    setBusy(true)
    const result = await handleReport(report.id, decision, reason.trim())
    if (result === null) {
      onHandled()
      return
    }
    setBusy(false)
    setProblem(result)
  }

  return (
    <li>
      <h3>
        <a href={linkTo('d', report.document_id)}>{report.title}</a>
      </h3>
      <p className="muted">{report.subject_name}</p>
      <StatusLabel status={report.document_status} />
      <p>
        <strong>{t(`report.${report.reason}`)}</strong>
      </p>
      {report.details && <p className="free-text">{report.details}</p>}
      <p className="muted">
        {t('review.reporter', { name: report.reporter ?? '–' })},{' '}
        {new Date(report.created_at).toLocaleDateString(language)}
      </p>
      {removing && <ReasonField value={reason} onChange={setReason} disabled={busy} />}
      {problem && (
        <StatusMessage kind="error" text={t(`review.${problem}`)}>
          {problem === 'changed' && (
            <button type="button" className="button" onClick={onHandled}>
              {t('review.reload')}
            </button>
          )}
        </StatusMessage>
      )}
      {report.can_decide ? (
        <div className="mine-actions">
          <button
            type="button"
            className="button-quiet"
            disabled={busy}
            onClick={() => void decide('keep')}
          >
            {t('review.keep')}
          </button>
          <button
            type="button"
            className="button-quiet"
            disabled={busy}
            onClick={() => void decide('remove')}
          >
            {removing ? t('review.confirmRemove') : t('review.remove')}
          </button>
        </div>
      ) : (
        <StatusMessage kind="info" text={t('review.own')} />
      )}
    </li>
  )
}

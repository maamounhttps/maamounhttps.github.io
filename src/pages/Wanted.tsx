import { useState, type SubmitEvent } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { LoadView } from '../components/LoadView'
import { MIN_REASON, ReasonField } from '../components/ReasonField'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { linkTo, linkToAdd, type Prefill } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { loadPublished, loadSubjects } from '../library/api'
import { academicYearOf } from '../library/naming'
import {
  askForDocument,
  closeRequest,
  confirmAnswer,
  loadRequests,
  wantDocument,
  type DocumentRequest,
  type RequestProblem,
} from '../library/requests'
import { DOC_TYPES, type DocType, type Subject } from '../library/types'

/** Runs one action, then shows the new list. Returns true if it worked. */
type Run = (action: () => Promise<RequestProblem | null>) => Promise<boolean>

async function loadBoard() {
  const [requests, subjects] = await Promise.all([loadRequests(), loadSubjects()])
  return { requests, subjects: subjects.filter((subject) => !subject.hidden) }
}
type Board = Awaited<ReturnType<typeof loadBoard>>

export default function Wanted(props: { prefill: Prefill; isReviewer: boolean }) {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadBoard, '')
  return (
    <section>
      <Breadcrumb links={[]} />
      <h1>{t('wanted.title')}</h1>
      <LoadView result={result} reload={reload}>
        {(board) => <BoardView first={board} {...props} />}
      </LoadView>
    </section>
  )
}

interface BoardProps {
  first: Board
  prefill: Prefill
  isReviewer: boolean
}

function BoardView({ first, prefill, isReviewer }: BoardProps) {
  const { t } = useI18n()
  // Replaced after each action, so the page never jumps back to "loading".
  const [requests, setRequests] = useState(first.requests)
  const [subject, setSubject] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<RequestProblem | 'done' | null>(null)

  const run: Run = async (action) => {
    setBusy(true)
    setMessage(null)
    const problem = await action().catch(() => 'failed' as const)
    // After a refusal too: perhaps the page was showing an old list.
    await loadRequests().then(setRequests, () => {})
    setBusy(false)
    setMessage(problem ?? 'done')
    return problem === null
  }

  const shown = requests.filter((request) => !subject || request.subject_slug === subject)
  const groups = (['open', 'found', 'closed'] as const).map((state) => ({
    state,
    items: shown.filter((request) => request.state === state),
  }))

  return (
    <>
      <p>{t('wanted.help')}</p>
      {/* Always visible, because the button may be far down the page. */}
      <div className="admin-message">
        {busy && (
          <p role="status" className="status">
            {t('admin.busy')}
          </p>
        )}
        {message === 'done' && <StatusMessage kind="info" text={t('admin.done')} />}
        {message && message !== 'done' && (
          <StatusMessage kind="error" text={t(`wanted.${message}`)} />
        )}
      </div>

      <details className="guide" open={prefill.subject !== undefined}>
        <summary>{t('wanted.ask')}</summary>
        <AskForm subjects={first.subjects} prefill={prefill} run={run} busy={busy} />
      </details>

      <div className="field">
        <label htmlFor="wanted-filter">{t('add.subject')}</label>
        <select
          id="wanted-filter"
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
        >
          <option value="">{t('search.all')}</option>
          {first.subjects.map((option) => (
            <option key={option.id} value={option.slug}>
              {option.name}
            </option>
          ))}
        </select>
      </div>

      {groups.map(
        ({ state, items }) =>
          // An empty "found" or "closed" list says nothing useful.
          (state === 'open' || items.length > 0) && (
            <section key={state}>
              <h2>{t(`wanted.${state}`, { count: String(items.length) })}</h2>
              {items.length === 0 && <p className="muted">{t('wanted.empty')}</p>}
              <ul className="mine">
                {items.map((request) => (
                  <RequestItem
                    key={request.id}
                    request={request}
                    isReviewer={isReviewer}
                    run={run}
                    busy={busy}
                  />
                ))}
              </ul>
            </section>
          ),
      )}
    </>
  )
}

interface ItemProps {
  request: DocumentRequest
  isReviewer: boolean
  run: Run
  busy: boolean
}

function RequestItem({ request, isReviewer, run, busy }: ItemProps) {
  const { t } = useI18n()
  const number = request.number === null ? '' : ` ${request.number}`
  const name = `${request.subject_name}, ${t(`type.${request.type}`)}${number}`
  // Every card has the same buttons: a screen reader also needs to know for which document.
  const label = (action: string) => t('admin.actionOn', { action, name })
  const vote = request.wanted_by_me ? t('wanted.notMe') : t('wanted.me')

  return (
    <li>
      <h3>{name}</h3>
      <p className="muted">
        {request.academic_year}. {t('wanted.people', { count: String(request.people) })}
      </p>
      {request.note && <p className="free-text">{request.note}</p>}
      {request.asked_by && (
        <p className="muted">{t('wanted.askedBy', { name: request.asked_by })}</p>
      )}
      {request.close_reason && (
        <p className="free-text">{t('mine.reason', { reason: request.close_reason })}</p>
      )}
      {request.answer && (
        <p>
          ✓ <a href={linkTo('d', request.answer.id)}>{request.answer.title}</a>
        </p>
      )}
      {request.state === 'open' && (
        <>
          <div className="mine-actions">
            <a
              aria-label={label(t('wanted.have'))}
              href={linkToAdd({
                subject: request.subject_slug,
                type: request.type,
                year: request.academic_year,
                ...(request.number !== null && { number: String(request.number) }),
              })}
            >
              {t('wanted.have')}
            </a>
            <button
              type="button"
              className="button-quiet"
              aria-label={label(vote)}
              disabled={busy}
              onClick={() => void run(() => wantDocument(request.id, !request.wanted_by_me))}
            >
              {vote}
            </button>
          </div>
          {request.candidates.length > 0 && (
            <Confirm request={request} name={name} run={run} busy={busy} />
          )}
          {isReviewer && <Close request={request} name={name} run={run} busy={busy} />}
        </>
      )}
    </li>
  )
}

type PartProps = Omit<ItemProps, 'isReviewer'> & { name: string }

/** Without a number, only a person can say which published document is the right one. */
function Confirm({ request, name, run, busy }: PartProps) {
  const { t } = useI18n()
  const [chosen, setChosen] = useState('')

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(() => confirmAnswer(request.id, chosen))
  }

  return (
    <details className="guide">
      <summary aria-label={t('admin.actionOn', { action: t('wanted.isOnline'), name })}>
        {t('wanted.isOnline')}
      </summary>
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor={`answer-${request.id}`}>{t('wanted.which')}</label>
          <select
            id={`answer-${request.id}`}
            required
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
          >
            <option value="">{t('add.choose')}</option>
            {request.candidates.map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.title}
              </option>
            ))}
          </select>
        </div>
        <button className="button" disabled={busy}>
          {t('wanted.confirm')}
        </button>
      </form>
    </details>
  )
}

/** For reviewers: closes an unsuitable request. */
function Close({ request, name, run, busy }: PartProps) {
  const { t } = useI18n()
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const tooShort = reason.trim().length < MIN_REASON
    setMissing(tooShort)
    if (!tooShort) void run(() => closeRequest(request.id, reason.trim()))
  }

  return (
    <details className="guide">
      <summary aria-label={t('admin.actionOn', { action: t('wanted.close'), name })}>
        {t('wanted.close')}
      </summary>
      <form onSubmit={handleSubmit}>
        <ReasonField value={reason} onChange={setReason} disabled={busy} />
        {missing && <StatusMessage kind="error" text={t('review.needReason')} />}
        <button className="button" disabled={busy}>
          {t('wanted.confirmClose')}
        </button>
      </form>
    </details>
  )
}

interface AskProps {
  subjects: Subject[]
  prefill: Prefill
  run: Run
  busy: boolean
}

function AskForm({ subjects, prefill, run, busy }: AskProps) {
  const { t } = useI18n()
  const thisYear = academicYearOf(new Date())
  const [slug, setSlug] = useState(
    subjects.some((subject) => subject.slug === prefill.subject) ? (prefill.subject ?? '') : '',
  )
  const [type, setType] = useState<DocType | ''>(prefill.type ?? '')
  const [number, setNumber] = useState(prefill.number ?? '')
  const [year, setYear] = useState(prefill.year ?? thisYear)
  const [note, setNote] = useState('')

  const start = Number(thisYear.slice(0, 4))
  const recentYears = Array.from({ length: 8 }, (_, i) => `${start - i}-${start - i + 1}`)
  const years = recentYears.includes(year) ? recentYears : [year, ...recentYears]

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const subject = subjects.find((option) => option.slug === slug)
    if (!subject || !type) return
    const asked = await run(() =>
      askForDocument({
        subjectId: subject.id,
        type,
        number: number === '' ? null : Number(number),
        academicYear: year,
        note,
      }),
    )
    if (!asked) return
    // Ready for the next request of the same subject.
    setNumber('')
    setNote('')
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)}>
      <p className="muted">{t('wanted.rule')}</p>
      <div className="field">
        <label htmlFor="ask-subject">{t('add.subject')}</label>
        <select
          id="ask-subject"
          required
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
        >
          <option value="">{t('add.choose')}</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.slug}>
              {subject.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="ask-type">{t('doc.type')}</label>
        <select
          id="ask-type"
          required
          value={type}
          onChange={(event) => setType(event.target.value as DocType | '')}
        >
          <option value="">{t('add.choose')}</option>
          {DOC_TYPES.map((docType) => (
            <option key={docType} value={docType}>
              {t(`type.${docType}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="ask-number">{t('add.number')}</label>
        <input
          id="ask-number"
          type="number"
          inputMode="numeric"
          min={1}
          max={99}
          value={number}
          onChange={(event) => setNumber(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="ask-year">{t('doc.year')}</label>
        <select id="ask-year" value={year} onChange={(event) => setYear(event.target.value)}>
          {years.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="ask-note">{t('wanted.note')}</label>
        <input
          id="ask-note"
          maxLength={200}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {slug && type && <AlreadyOnline slug={slug} type={type} number={number} year={year} />}
      <button className="button" disabled={busy}>
        {t('wanted.ask')}
      </button>
    </form>
  )
}

/** Perhaps the document is already here. If the list cannot be loaded, the form still works. */
function AlreadyOnline(props: { slug: string; type: DocType; number: string; year: string }) {
  const { t } = useI18n()
  const { result } = useLoad(loadPublished, '')
  if (result.status !== 'ready') return null
  const matches = result.data.filter(
    (doc) =>
      doc.subject.slug === props.slug &&
      doc.type === props.type &&
      doc.academic_year === props.year &&
      (props.number === '' || doc.number === Number(props.number)),
  )
  if (matches.length === 0) return null
  return (
    <StatusMessage kind="info" title={t('wanted.already')} text={t('wanted.alreadyText')}>
      <ul>
        {matches.slice(0, 10).map((doc) => (
          <li key={doc.id}>
            <a href={linkTo('d', doc.id)}>{doc.title}</a>
          </li>
        ))}
      </ul>
    </StatusMessage>
  )
}

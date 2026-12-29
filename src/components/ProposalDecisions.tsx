import { useState, type SubmitEvent } from 'react'
import { APP_NAME } from '../config'
import { useI18n } from '../i18n/useI18n'
import {
  approveClass,
  approveSubject,
  newClassCode,
  refuseProposal,
  type AdminProblem,
} from '../library/admin'
import { codeDate, filledIn, LEVELS, type WaitingProposal } from '../library/proposals'
import { MIN_REASON } from './ReasonField'
import { StatusMessage } from './StatusMessage'
import { SubjectFields, SubjectRows } from './SubjectRows'

interface Created {
  name: string
  code: string
  email: string | null
}

type Run = (action: () => Promise<AdminProblem | null>) => Promise<boolean>

/** For the admin only: every class and subject that waits for a decision. */
export function ProposalDecisions(props: {
  proposals: WaitingProposal[]
  run: Run
  busy: boolean
}) {
  const { t } = useI18n()
  const { proposals, run, busy } = props
  // Kept here, because an approved proposal leaves the list. The code cannot be read again.
  const [created, setCreated] = useState<Created | null>(null)

  return (
    <section>
      <h2>{t('admin.proposals', { count: String(proposals.length) })}</h2>
      {created && (
        <>
          <StatusMessage
            kind="info"
            text={t('admin.classCreated', { name: created.name, code: created.code })}
          />
          {created.email && <CodeEmail {...created} email={created.email} />}
        </>
      )}
      {proposals.length === 0 && <p className="muted">{t('admin.noProposals')}</p>}
      <ul className="mine">
        {proposals.map((proposal) => (
          <Proposal
            key={proposal.id}
            proposal={proposal}
            run={run}
            busy={busy}
            onCreated={setCreated}
          />
        ))}
      </ul>
    </section>
  )
}

interface ItemProps {
  proposal: WaitingProposal
  run: Run
  busy: boolean
  onCreated: (created: Created) => void
}

/** Opens the admin's own mail app with the message ready. The site itself sends nothing. */
function CodeEmail({ name, code, email }: Created & { email: string }) {
  const { t } = useI18n()
  const subject = t('admin.emailSubject', { app: APP_NAME, name })
  const body = t('admin.emailBody', { app: APP_NAME, name, code, address: window.location.origin })
  return (
    <p>
      <a
        className="button-second"
        href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
      >
        {t('admin.sendCode')}
      </a>{' '}
      <span className="free-text">{email}</span>
    </p>
  )
}

function Proposal(props: ItemProps) {
  const { t, language } = useI18n()
  const { proposal } = props
  const isClass = proposal.kind === 'class'
  const name = isClass
    ? proposal.class_name
    : `${proposal.subjects[0]?.name ?? ''} (${proposal.class_name})`

  return (
    <li>
      <h3>{t(`propose.${proposal.kind}Named`, { name })}</h3>
      <p className="muted small">
        {t('admin.proposedBy', { name: proposal.proposed_by })},{' '}
        {new Date(proposal.created_at).toLocaleDateString(language)}
      </p>
      {proposal.message && <p className="free-text">{proposal.message}</p>}
      {isClass && <p>{t(proposal.will_join ? 'admin.willJoin' : 'admin.staysInClass')}</p>}
      <details className="guide">
        <summary aria-label={t('admin.actionOn', { action: t('admin.approve'), name })}>
          {t('admin.approve')}
        </summary>
        {isClass ? <ApproveClass {...props} /> : <ApproveSubject {...props} />}
      </details>
      <Refuse {...props} name={name} />
    </li>
  )
}

function ApproveClass({ proposal, run, busy, onCreated }: ItemProps) {
  const { t } = useI18n()
  const [name, setName] = useState(proposal.class_name)
  const [level, setLevel] = useState(proposal.level ?? '')
  const [subjects, setSubjects] = useState(proposal.subjects)
  const [date, setDate] = useState(() => codeDate(new Date()))
  const [code, setCode] = useState(newClassCode)
  const levels = LEVELS.includes(level) || level === '' ? LEVELS : [level, ...LEVELS]
  const id = proposal.id

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    // The database keeps the code in capitals: show and send the same text.
    const clean = code.trim().toUpperCase()
    const done = await run(() =>
      approveClass(id, { name, level, subjects: filledIn(subjects), code: clean, expiresOn: date }),
    )
    if (done) onCreated({ name: name.trim(), code: clean, email: proposal.email })
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)}>
      <div className="field">
        <label htmlFor={`name-${id}`}>{t('propose.className')}</label>
        <input
          id={`name-${id}`}
          required
          minLength={2}
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`level-${id}`}>{t('propose.level')}</label>
        <select
          id={`level-${id}`}
          required
          value={level}
          onChange={(event) => setLevel(event.target.value)}
        >
          {levels.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </div>
      <SubjectRows subjects={subjects} onChange={setSubjects} />
      <div className="field">
        <label htmlFor={`code-${id}`}>{t('admin.newCode')}</label>
        <input
          id={`code-${id}`}
          required
          pattern="[A-Za-z0-9\-]{10,64}"
          autoComplete="off"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`date-${id}`}>{t('admin.codeDate')}</label>
        <input
          id={`date-${id}`}
          type="date"
          required
          aria-describedby={`date-help-${id}`}
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
        <p id={`date-help-${id}`} className="muted">
          {t('admin.approveHelp')}
        </p>
      </div>
      <button className="button" disabled={busy}>
        {t('admin.createClass')}
      </button>
    </form>
  )
}

function ApproveSubject({ proposal, run, busy }: ItemProps) {
  const { t } = useI18n()
  const [subject, setSubject] = useState(proposal.subjects[0] ?? { name: '', semester: 1 })

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(() => approveSubject(proposal.id, subject))
  }

  return (
    <form onSubmit={handleSubmit}>
      <SubjectFields subject={subject} onChange={setSubject} required />
      <button className="button" disabled={busy}>
        {t('admin.newSubject')}
      </button>
    </form>
  )
}

function Refuse({ proposal, run, busy, name }: ItemProps & { name: string }) {
  const { t } = useI18n()
  const [reason, setReason] = useState('')

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(() => refuseProposal(proposal.id, reason.trim()))
  }

  return (
    <details className="guide">
      <summary aria-label={t('admin.actionOn', { action: t('admin.refuse'), name })}>
        {t('admin.refuse')}
      </summary>
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor={`reason-${proposal.id}`}>{t('admin.refuseReason')}</label>
          <textarea
            id={`reason-${proposal.id}`}
            required
            minLength={MIN_REASON}
            maxLength={1000}
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <button className="button-second" disabled={busy}>
          {t('admin.confirmRefuse')}
        </button>
      </form>
    </details>
  )
}

import { useState, type SubmitEvent } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { MyProposals } from '../components/MyProposals'
import { StatusMessage } from '../components/StatusMessage'
import { SubjectFields, SubjectRows } from '../components/SubjectRows'
import { useI18n } from '../i18n/useI18n'
import {
  LEVELS,
  proposeClass,
  proposeSubject,
  type ProposalProblem,
  type ProposedSubject,
} from '../library/proposals'

const EMPTY: ProposedSubject = { name: '', semester: 1 }

/** Members propose a subject or a class. Somebody without a class proposes a class. */
export default function Propose({ isMember }: { isMember: boolean }) {
  const { t } = useI18n()
  // Changes after each proposal: the list is loaded again and the form is empty.
  const [sent, setSent] = useState(0)

  return (
    <section>
      {isMember ? (
        <Breadcrumb links={[]} />
      ) : (
        <p>
          <a href="#/">{t('propose.haveCode')}</a>
        </p>
      )}
      <h1>{t(isMember ? 'propose.title' : 'propose.classTitle')}</h1>
      <p>{t('propose.help')}</p>
      {sent > 0 && <StatusMessage kind="info" text={t('propose.sent')} />}
      <MyProposals key={`list-${sent}`} />
      {isMember ? (
        <>
          <h2>{t('propose.subjectTitle')}</h2>
          <SubjectForm key={`subject-${sent}`} onSent={() => setSent(sent + 1)} />
          <details className="guide" key={`class-${sent}`}>
            <summary>{t('propose.classTitle')}</summary>
            <p className="muted">{t('propose.staysInClass')}</p>
            <ClassForm isMember onSent={() => setSent(sent + 1)} />
          </details>
        </>
      ) : (
        <ClassForm key={sent} isMember={false} onSent={() => setSent(sent + 1)} />
      )}
    </section>
  )
}

/** Sends one form. The text stays in the form when it fails. */
function useSending(onSent: () => void) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<ProposalProblem | null>(null)

  async function send(action: () => Promise<ProposalProblem | null>) {
    setBusy(true)
    setProblem(null)
    const result = await action().catch(() => 'failed' as const)
    setBusy(false)
    if (result === null) {
      window.scrollTo(0, 0)
      onSent()
    } else setProblem(result)
  }
  return { busy, problem, send }
}

function SubjectForm({ onSent }: { onSent: () => void }) {
  const { t } = useI18n()
  const { busy, problem, send } = useSending(onSent)
  const [subject, setSubject] = useState(EMPTY)
  const [message, setMessage] = useState('')

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    void send(() => proposeSubject(subject, message))
  }

  return (
    <form onSubmit={handleSubmit}>
      <SubjectFields subject={subject} onChange={setSubject} required />
      <MessageField
        id="subject-message"
        label={t('propose.message')}
        value={message}
        onChange={setMessage}
      />
      {problem && <StatusMessage kind="error" text={t(`propose.${problem}`)} />}
      <button className="button" disabled={busy}>
        {t('propose.sendSubject')}
      </button>
    </form>
  )
}

function ClassForm({ isMember, onSent }: { isMember: boolean; onSent: () => void }) {
  const { t } = useI18n()
  const { busy, problem, send } = useSending(onSent)
  const [className, setClassName] = useState('')
  const [level, setLevel] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [subjects, setSubjects] = useState([EMPTY])
  const [message, setMessage] = useState('')

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    void send(() => proposeClass({ className, level, displayName, subjects, message }))
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="class-name">{t('propose.className')}</label>
        <input
          id="class-name"
          required
          minLength={2}
          maxLength={40}
          autoComplete="off"
          value={className}
          onChange={(event) => setClassName(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="class-level">{t('propose.level')}</label>
        <select
          id="class-level"
          required
          value={level}
          onChange={(event) => setLevel(event.target.value)}
        >
          <option value="">{t('add.choose')}</option>
          {LEVELS.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </div>
      {!isMember && (
        <div className="field">
          <label htmlFor="class-person">{t('join.name')}</label>
          <input
            id="class-person"
            required
            minLength={2}
            maxLength={40}
            pattern="[^@]*"
            autoComplete="off"
            aria-describedby="class-person-help"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
          />
          <p id="class-person-help" className="muted">
            {t('propose.nameHelp')}
          </p>
        </div>
      )}
      <SubjectRows subjects={subjects} onChange={setSubjects} />
      <MessageField
        id="class-message"
        label={t('propose.message')}
        value={message}
        onChange={setMessage}
      />
      <p className="muted">{t('propose.emailNotice')}</p>
      {problem && <StatusMessage kind="error" text={t(`propose.${problem}`)} />}
      <button className="button" disabled={busy}>
        {t('propose.sendClass')}
      </button>
    </form>
  )
}

function MessageField(props: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="field">
      <label htmlFor={props.id}>{props.label}</label>
      <textarea
        id={props.id}
        rows={3}
        maxLength={300}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </div>
  )
}

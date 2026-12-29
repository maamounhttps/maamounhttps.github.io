import { useState, type SubmitEvent } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { LoadView } from '../components/LoadView'
import { ProposalDecisions } from '../components/ProposalDecisions'
import { StatusLabel } from '../components/StatusLabel'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import {
  deleteSubject,
  fileCodeOf,
  freeFile,
  loadAdminOverview,
  newClassCode,
  orderSubjects,
  removeMember,
  restoreDocument,
  saveSubject,
  setClassCode,
  setModerator,
  STORAGE_LIMIT,
  type AdminOverview,
  type AdminProblem,
  type AdminSubject,
  type FinishedDocument,
} from '../library/admin'
import { fileSize } from '../library/naming'
import { loadWaitingProposals } from '../library/proposals'

/** Everything on this page. The subjects, the members and the code are those of one class. */
async function loadPage(classId = '') {
  const [overview, proposals] = await Promise.all([
    loadAdminOverview(classId),
    loadWaitingProposals(),
  ])
  return { overview, proposals }
}
type PageData = Awaited<ReturnType<typeof loadPage>>

/** Runs one action, then shows the new data. Returns true if it worked. */
type Run = (action: () => Promise<AdminProblem | null>) => Promise<boolean>

interface PartProps {
  data: AdminOverview
  run: Run
  busy: boolean
}

export default function Admin() {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadPage, '')
  return (
    <section>
      <Breadcrumb links={[]} />
      <h1>{t('admin.title')}</h1>
      <LoadView result={result} reload={reload}>
        {(first) => <Parts first={first} />}
      </LoadView>
    </section>
  )
}

function Parts({ first }: { first: PageData }) {
  const { t } = useI18n()
  // Replaced after each action, so the page never jumps back to "loading".
  const [page, setPage] = useState(first)
  const data = page.overview
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<AdminProblem | 'done' | null>(null)

  async function chooseClass(classId: string) {
    setBusy(true)
    setMessage(null)
    await loadPage(classId).then(setPage, () => setMessage('failed'))
    setBusy(false)
  }

  const run: Run = async (action) => {
    setBusy(true)
    setMessage(null)
    const problem = await action().catch(() => 'failed' as const)
    // After a refusal too: perhaps the page was showing old data.
    await loadPage(data.class_id).then(setPage, () => {})
    setBusy(false)
    setMessage(problem ?? 'done')
    return problem === null
  }

  const props = { data, run, busy }
  return (
    <>
      {/* Always visible, because the button may be far down the page. */}
      <div className="admin-message">
        {busy && (
          <p role="status" className="status">
            {t('admin.busy')}
          </p>
        )}
        {message === 'done' && <StatusMessage kind="info" text={t('admin.done')} />}
        {message && message !== 'done' && (
          <StatusMessage kind="error" text={t(`admin.${message}`)} />
        )}
      </div>
      <ProposalDecisions proposals={page.proposals} run={run} busy={busy} />
      <h2>{t('admin.class')}</h2>
      <div className="field">
        <label htmlFor="admin-class">{t('admin.chooseClass')}</label>
        <select
          id="admin-class"
          value={data.class_id}
          disabled={busy}
          onChange={(event) => void chooseClass(event.target.value)}
        >
          {data.classes.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name} ({option.level})
            </option>
          ))}
        </select>
      </div>
      {/* The key empties the forms: a text written for one class never goes to another. */}
      <div key={data.class_id}>
        <Subjects {...props} />
        <ClassCode {...props} />
        <Members {...props} />
      </div>
      <Storage {...props} />
    </>
  )
}

function Storage({ data, run, busy }: PartProps) {
  const { t, language } = useI18n()
  const used = data.storage.reduce((total, part) => total + part.bytes, 0)
  return (
    <section>
      <h2>{t('admin.storage')}</h2>
      <p id="storage-used">
        {t('admin.used', {
          used: fileSize(used, language),
          limit: fileSize(STORAGE_LIMIT, language),
        })}
      </p>
      <meter
        aria-labelledby="storage-used"
        min={0}
        max={STORAGE_LIMIT}
        high={STORAGE_LIMIT * 0.8}
        value={used}
      />
      {used > STORAGE_LIMIT * 0.8 && <StatusMessage kind="error" text={t('admin.almostFull')} />}
      <dl className="details">
        {data.storage.map((part) => (
          <div key={part.status}>
            <dt>{part.status === 'unused' ? t('admin.unused') : t(`status.${part.status}`)}</dt>
            <dd>
              {fileSize(part.bytes, language)} ({part.files})
            </dd>
          </div>
        ))}
      </dl>

      <h3>{t('admin.finished')}</h3>
      <p className="muted">
        {data.finished.length === 0 ? t('admin.noFinished') : t('admin.finishedHelp')}
      </p>
      <ul className="mine">
        {data.finished.map((doc) => (
          <Finished key={doc.id} doc={doc} run={run} busy={busy} />
        ))}
      </ul>
    </section>
  )
}

function Finished({ doc, run, busy }: { doc: FinishedDocument; run: Run; busy: boolean }) {
  const { t, language } = useI18n()
  return (
    <li>
      <h4>
        <a href={linkTo('d', doc.id)}>{doc.title}</a>
      </h4>
      <p className="muted">
        {doc.subject_name}, {t('doc.version')} {doc.version}, {fileSize(doc.bytes, language)}
      </p>
      <StatusLabel status={doc.status} />
      {doc.reason && <p className="free-text">{doc.reason}</p>}
      <div className="mine-actions">
        <button
          type="button"
          className="button-quiet"
          disabled={busy}
          onClick={() => void run(() => restoreDocument(doc.id))}
        >
          {doc.status === 'rejected' ? t('admin.reopen') : t('admin.restore')}
        </button>
        <ConfirmButton
          label={t('admin.freeFile')}
          confirm={t('admin.confirmFree')}
          disabled={busy}
          onConfirm={() => void run(() => freeFile(doc.file_path))}
        />
      </div>
    </li>
  )
}

/** The first click asks, the second one acts. */
function ConfirmButton(props: {
  label: string
  confirm: string
  disabled: boolean
  onConfirm: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  return (
    <button
      type="button"
      className="button-quiet"
      disabled={props.disabled}
      onBlur={() => setConfirming(false)}
      onClick={() => {
        setConfirming(!confirming)
        if (confirming) props.onConfirm()
      }}
    >
      {confirming ? props.confirm : props.label}
    </button>
  )
}

function Subjects({ data, run, busy }: PartProps) {
  const { t } = useI18n()
  const [editing, setEditing] = useState<string | null>(null)
  const { subjects } = data

  /** Swaps a subject with its neighbour of the same semester. */
  function move(index: number, step: 1 | -1) {
    const ids = subjects.map((subject) => subject.id)
    const [moved] = ids.splice(index, 1)
    if (!moved) return
    ids.splice(index + step, 0, moved)
    void run(() => orderSubjects(ids))
  }

  return (
    <section>
      <h2>{t('admin.subjects')}</h2>
      <ul className="mine">
        {subjects.map((subject, index) => {
          const isEditing = editing === subject.id
          const canMove = (step: 1 | -1) => subjects[index + step]?.semester === subject.semester
          return (
            <li key={subject.id}>
              <h3>
                {subject.name}
                {subject.hidden && ` (${t('home.hidden')})`}
              </h3>
              <p className="muted">
                {t('home.semester', { number: String(subject.semester) })},{' '}
                {t('admin.documents', { count: String(subject.documents) })}
              </p>
              <div className="mine-actions">
                <button
                  type="button"
                  className="button-quiet"
                  disabled={busy || !canMove(-1)}
                  aria-label={t('admin.actionOn', { action: t('photo.up'), name: subject.name })}
                  onClick={() => move(index, -1)}
                >
                  {t('photo.up')}
                </button>
                <button
                  type="button"
                  className="button-quiet"
                  disabled={busy || !canMove(1)}
                  aria-label={t('admin.actionOn', { action: t('photo.down'), name: subject.name })}
                  onClick={() => move(index, 1)}
                >
                  {t('photo.down')}
                </button>
                <button
                  type="button"
                  className="button-quiet"
                  disabled={busy}
                  aria-expanded={isEditing}
                  aria-label={t('admin.actionOn', { action: t('admin.edit'), name: subject.name })}
                  onClick={() => setEditing(isEditing ? null : subject.id)}
                >
                  {t('admin.edit')}
                </button>
                {subject.documents === 0 && (
                  <ConfirmButton
                    label={t('photo.delete')}
                    confirm={t('admin.confirmDelete')}
                    disabled={busy}
                    onConfirm={() => void run(() => deleteSubject(subject.id))}
                  />
                )}
              </div>
              {isEditing && (
                <SubjectForm
                  subject={subject}
                  classId={data.class_id}
                  run={run}
                  busy={busy}
                  onSaved={() => setEditing(null)}
                />
              )}
            </li>
          )
        })}
      </ul>
      <details className="guide">
        <summary>{t('admin.newSubject')}</summary>
        {/* The key empties the form when a subject was added. */}
        <SubjectForm
          key={subjects.length}
          subject={null}
          classId={data.class_id}
          run={run}
          busy={busy}
        />
      </details>
    </section>
  )
}

function SubjectForm(props: {
  subject: AdminSubject | null
  classId: string
  run: Run
  busy: boolean
  onSaved?: () => void
}) {
  const { t } = useI18n()
  const { subject } = props
  const id = subject?.id ?? 'new'
  const [name, setName] = useState(subject?.name ?? '')
  const [fileCode, setFileCode] = useState(subject?.file_code ?? '')
  const [semester, setSemester] = useState(subject?.semester ?? 1)
  const [hidden, setHidden] = useState(subject?.hidden ?? false)

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const saved = await props.run(() =>
      saveSubject({
        id: subject?.id ?? null,
        classId: props.classId,
        name,
        file_code: fileCode,
        semester,
        hidden,
      }),
    )
    if (saved) props.onSaved?.()
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)}>
      <div className="field">
        <label htmlFor={`name-${id}`}>{t('admin.name')}</label>
        <input
          id={`name-${id}`}
          required
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`code-${id}`}>{t('admin.fileCode')}</label>
        <input
          id={`code-${id}`}
          pattern="[A-Za-z0-9]{1,20}"
          maxLength={20}
          placeholder={fileCodeOf(name)}
          value={fileCode}
          onChange={(event) => setFileCode(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`semester-${id}`}>{t('admin.semester')}</label>
        <select
          id={`semester-${id}`}
          value={semester}
          onChange={(event) => setSemester(Number(event.target.value))}
        >
          {[1, 2, 3, 4, 5, 6].map((number) => (
            <option key={number}>{number}</option>
          ))}
        </select>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={hidden}
          onChange={(event) => setHidden(event.target.checked)}
        />
        {t('admin.hide')}
      </label>
      <button className="button" disabled={props.busy}>
        {t('admin.save')}
      </button>
    </form>
  )
}

function ClassCode({ data, run, busy }: PartProps) {
  const { t, language } = useI18n()
  const [code, setCode] = useState('')
  const [date, setDate] = useState('')
  const [saved, setSaved] = useState<string | null>(null)
  const expired = !data.code_expires_at || new Date(data.code_expires_at) <= new Date()

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = code.trim().toUpperCase()
    if (await run(() => setClassCode(clean, date, data.class_id))) {
      setSaved(clean)
      setCode('')
    }
  }

  return (
    <section>
      <h2>{t('admin.code')}</h2>
      <p>
        {expired || !data.code_expires_at
          ? t('admin.codeExpired')
          : t('admin.codeUntil', {
              date: new Date(data.code_expires_at).toLocaleDateString(language),
            })}
      </p>
      <p className="muted">{t('admin.codeHelp')}</p>
      {saved && <StatusMessage kind="info" text={t('admin.codeSaved', { code: saved })} />}
      <form onSubmit={(event) => void handleSubmit(event)}>
        <div className="field">
          <label htmlFor="class-code">{t('admin.newCode')}</label>
          <input
            id="class-code"
            required
            pattern="[A-Za-z0-9\-]{10,64}"
            autoComplete="off"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </div>
        <button type="button" className="button-quiet" onClick={() => setCode(newClassCode())}>
          {t('admin.suggest')}
        </button>
        <div className="field">
          <label htmlFor="class-code-date">{t('admin.codeDate')}</label>
          <input
            id="class-code-date"
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
        <button className="button" disabled={busy}>
          {t('admin.replaceCode')}
        </button>
      </form>
    </section>
  )
}

function Members({ data, run, busy }: PartProps) {
  const { t, language } = useI18n()
  return (
    <section>
      <h2>{t('admin.members', { count: String(data.members.length) })}</h2>
      <p className="muted">{t('admin.membersHelp')}</p>
      <ul className="mine">
        {data.members.map((member) => (
          <li key={member.id}>
            <h3>{member.display_name}</h3>
            <p className="muted">
              {t(`role.${member.role}`)}, {new Date(member.joined_at).toLocaleDateString(language)}
            </p>
            {member.role !== 'admin' && (
              <div className="mine-actions">
                <ConfirmButton
                  label={
                    member.role === 'student' ? t('admin.makeModerator') : t('admin.makeStudent')
                  }
                  confirm={t('admin.confirmRole', { name: member.display_name })}
                  disabled={busy}
                  onConfirm={() =>
                    void run(() => setModerator(member.id, member.role === 'student'))
                  }
                />
                <ConfirmButton
                  label={t('admin.removeMember')}
                  confirm={t('admin.confirmRemove', { name: member.display_name })}
                  disabled={busy}
                  onConfirm={() => void run(() => removeMember(member.id, data.class_id))}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

import { useRef, useState, type SubmitEvent } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { LoadView } from '../components/LoadView'
import { PhotoEditor } from '../components/PhotoEditor'
import { PhotoGuide, Rules } from '../components/SendGuide'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { linkTo, type Route } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { loadDocument, loadMyDocuments, loadSubjects } from '../library/api'
import { findFileProblem, sha256, type FileProblem } from '../library/fileCheck'
import { academicYearOf } from '../library/naming'
import { sendDocument, type SendAction, type SendProblem } from '../library/send'
import {
  DOC_TYPES,
  SHARING_BASES,
  type DocType,
  type SharingBasis,
  type Subject,
} from '../library/types'
import { photosToPdf, type PhotoPage } from '../photos/image'

type AddRoute = Extract<Route, { page: 'add' | 'replace' | 'resend' }>

/** The values shown when the form opens. */
interface Start {
  subjectId: string
  type: DocType | ''
  number: string
  title: string
  year: string
  hasSolution: boolean
  basis: SharingBasis | ''
}

interface FormData {
  subjects: Subject[]
  start: Start
  action: SendAction
  oldTitle: string | null
}

/** Loads what the form needs. The argument is "add", "replace/{id}" or "resend/{id}". */
async function loadForm(request: string): Promise<FormData | null> {
  const [page, id = ''] = request.split('/')
  const subjects = (await loadSubjects()).filter((subject) => !subject.hidden)

  if (page === 'replace') {
    const doc = await loadDocument(id)
    if (doc?.status !== 'approved') return null
    return {
      subjects: subjects.filter((subject) => subject.id === doc.subject.id),
      start: {
        subjectId: doc.subject.id,
        type: doc.type,
        number: doc.number === null ? '' : String(doc.number),
        title: doc.title,
        year: doc.academic_year,
        hasSolution: doc.has_solution,
        basis: '',
      },
      action: { kind: 'submit', replacesId: doc.id },
      oldTitle: doc.title,
    }
  }

  if (page === 'resend') {
    const doc = (await loadMyDocuments()).find((mine) => mine.id === id)
    if (doc?.status !== 'needs_changes') return null
    return {
      subjects,
      start: {
        subjectId: doc.subject_id,
        type: doc.type,
        number: doc.number === null ? '' : String(doc.number),
        title: doc.title,
        year: doc.academic_year,
        hasSolution: doc.has_solution,
        basis: doc.sharing_basis,
      },
      action: { kind: 'resubmit', documentId: doc.id, oldPath: doc.file_path },
      oldTitle: null,
    }
  }

  return {
    subjects,
    start: {
      subjectId: '',
      type: '',
      number: '',
      title: '',
      year: academicYearOf(new Date()),
      hasSolution: false,
      basis: '',
    },
    action: { kind: 'submit', replacesId: null },
    oldTitle: null,
  }
}

export default function AddDocument(props: { userId: string; isAdmin: boolean; route: AddRoute }) {
  const { t } = useI18n()
  const { route } = props
  const request = route.page === 'add' ? 'add' : `${route.page}/${route.id}`
  const { result, reload } = useLoad(loadForm, request)
  const title = {
    add: t('add.title'),
    replace: t('add.replaceTitle'),
    resend: t('add.resendTitle'),
  }[route.page]

  return (
    <section>
      <Breadcrumb links={[]} />
      <h1>{title}</h1>
      <LoadView result={result} reload={reload}>
        {(data) => {
          if (!data) return <StatusMessage kind="error" text={t('add.unavailable')} />
          const start = { ...data.start }
          if (route.page === 'add') {
            start.subjectId = data.subjects.find((s) => s.slug === route.subject)?.id ?? ''
            start.type = route.type ?? ''
            start.number = route.number ?? ''
            start.year = route.year ?? start.year
          }
          return (
            <AddForm
              {...data}
              start={start}
              userId={props.userId}
              // Direct publishing exists only for a new document.
              canPublish={props.isAdmin && route.page === 'add'}
            />
          )
        }}
      </LoadView>
    </section>
  )
}

type Problem = FileProblem | SendProblem | 'noPhotos'
interface PreparedFile {
  pdf: Blob
  hash: string
  pageCount: number
}

interface FormProps extends FormData {
  userId: string
  canPublish: boolean
}

function AddForm({ subjects, start, action, oldTitle, userId, canPublish }: FormProps) {
  const { t } = useI18n()
  const [source, setSource] = useState<'pdf' | 'photos'>('pdf')
  const [file, setFile] = useState<File | null>(null)
  const [pages, setPages] = useState<PhotoPage[]>([])
  const [fileInput, setFileInput] = useState(0)
  const [subjectId, setSubjectId] = useState(start.subjectId)
  const [type, setType] = useState(start.type)
  const [number, setNumber] = useState(start.number)
  const [title, setTitle] = useState(start.title)
  const [year, setYear] = useState(start.year)
  const [hasSolution, setHasSolution] = useState(start.hasSolution)
  const [basis, setBasis] = useState(start.basis)
  const [accepted, setAccepted] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [sent, setSent] = useState<{ id: string; published: boolean } | null>(null)
  // After a lost connection: the file that already arrived, so it is not sent twice.
  const arrived = useRef<{ hash: string; path: string } | null>(null)
  const busy = progress !== null

  const thisYear = Number(academicYearOf(new Date()).slice(0, 4))
  const recentYears = Array.from({ length: 8 }, (_, i) => `${thisYear - i}-${thisYear - i + 1}`)
  const years = recentYears.includes(start.year) ? recentYears : [start.year, ...recentYears]

  async function preparePhotos(): Promise<PreparedFile | Problem> {
    if (pages.length === 0) return 'noPhotos'
    const total = String(pages.length)
    const pdf = await photosToPdf(pages, (page) =>
      setProgress(t('add.preparing', { page: String(page), total })),
    )
    const fileProblem = await findFileProblem(pdf)
    return fileProblem ?? { pdf, hash: await sha256(pdf), pageCount: pages.length }
  }

  async function preparePdf(): Promise<PreparedFile | Problem> {
    if (!file) return 'empty'
    const fileProblem = await findFileProblem(file)
    if (fileProblem) return fileProblem
    let reader: typeof import('../library/pdf')
    try {
      reader = await import('../library/pdf')
    } catch {
      return 'network' // the PDF reader itself could not be downloaded
    }
    try {
      const opened = await reader.openPdf(file)
      const pageCount = opened.numPages
      await opened.loadingTask.destroy()
      return { pdf: file, hash: await sha256(file), pageCount }
    } catch {
      return 'notPdf'
    }
  }

  async function send(finalAction: SendAction): Promise<{ id: string } | { problem: Problem }> {
    if (!type || !basis) return { problem: 'refused' }
    const prepared = source === 'pdf' ? await preparePdf() : await preparePhotos()
    if (typeof prepared === 'string') return { problem: prepared }

    const known = arrived.current
    const uploaded = known?.hash === prepared.hash ? known.path : undefined
    const result = await sendDocument(
      userId,
      prepared,
      {
        subjectId,
        type,
        number: number === '' ? null : Number(number),
        title: title.trim(),
        academicYear: year,
        hasSolution,
        sharingBasis: basis,
      },
      finalAction,
      {
        uploaded,
        onProgress: (percent) => setProgress(t('add.uploading', { percent: String(percent) })),
      },
    )
    arrived.current =
      'problem' in result && result.uploaded
        ? { hash: prepared.hash, path: result.uploaded }
        : null
    return result
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const button = event.nativeEvent.submitter as HTMLButtonElement | null
    const publish = canPublish && button?.value === 'publish'
    setProgress(t('add.busy'))
    setProblem(null)
    setSent(null)
    const result = await send(publish ? { kind: 'publish' } : action).catch(() => ({
      problem: 'failed' as const,
    }))
    setProgress(null)

    if ('problem' in result) {
      setProblem(result.problem)
      return
    }
    setSent({ id: result.id, published: publish })
    // Ready for the next document of the same series: only the file part is cleared.
    for (const page of pages) URL.revokeObjectURL(page.smallUrl)
    setPages([])
    setFile(null)
    setFileInput((n) => n + 1)
    setNumber('')
    setTitle('')
    setAccepted(false)
  }

  const success = sent && (
    <StatusMessage kind="info" text={sent.published ? t('add.done') : t('add.sent')}>
      {sent.published ? (
        <a href={linkTo('d', sent.id)}>{t('add.open')}</a>
      ) : (
        <a href={linkTo('mine')}>{t('mine.title')}</a>
      )}
    </StatusMessage>
  )
  // A correction or a better version is sent once: the form is not useful any more.
  if (success && (action.kind === 'resubmit' || oldTitle !== null)) return success

  return (
    <form onSubmit={(event) => void handleSubmit(event)}>
      <p>{oldTitle === null ? t('add.text') : t('add.replaceText', { title: oldTitle })}</p>
      {canPublish && <p className="muted">{t('add.adminText')}</p>}
      <Rules />

      <fieldset disabled={busy}>
        <legend>{t('add.source')}</legend>
        {(['pdf', 'photos'] as const).map((option) => (
          <label key={option} className="check">
            <input
              type="radio"
              name="source"
              checked={source === option}
              onChange={() => setSource(option)}
            />
            {option === 'pdf' ? t('add.sourcePdf') : t('add.sourcePhotos')}
          </label>
        ))}
      </fieldset>

      {source === 'pdf' ? (
        <div className="field">
          <label htmlFor="add-file">{t('add.file')}</label>
          <input
            key={fileInput}
            id="add-file"
            type="file"
            accept="application/pdf,.pdf"
            required
            disabled={busy}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </div>
      ) : (
        <>
          <PhotoGuide />
          <PhotoEditor pages={pages} setPages={setPages} disabled={busy} />
        </>
      )}

      <fieldset disabled={busy} className="plain">
        <div className="field">
          <label htmlFor="add-subject">{t('add.subject')}</label>
          <select
            id="add-subject"
            required
            value={subjectId}
            onChange={(event) => setSubjectId(event.target.value)}
          >
            <option value="">{t('add.choose')}</option>
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-type">{t('doc.type')}</label>
          <select
            id="add-type"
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
          <label htmlFor="add-number">{t('add.number')}</label>
          <input
            id="add-number"
            type="number"
            inputMode="numeric"
            min={1}
            max={99}
            value={number}
            onChange={(event) => setNumber(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="add-title">{t('add.docTitle')}</label>
          <input
            id="add-title"
            required
            minLength={2}
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="add-year">{t('doc.year')}</label>
          <select id="add-year" value={year} onChange={(event) => setYear(event.target.value)}>
            {years.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-basis">{t('doc.basis')}</label>
          <select
            id="add-basis"
            required
            value={basis}
            onChange={(event) => setBasis(event.target.value as SharingBasis | '')}
          >
            <option value="">{t('add.choose')}</option>
            {SHARING_BASES.map((option) => (
              <option key={option} value={option}>
                {t(`basis.${option}`)}
              </option>
            ))}
          </select>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={hasSolution}
            onChange={(event) => setHasSolution(event.target.checked)}
          />
          {t('add.hasSolution')}
        </label>
        <label className="check">
          <input
            id="add-accept"
            type="checkbox"
            required
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
          />
          {t('rules.accept')}
        </label>
      </fieldset>

      <p role="status">{progress}</p>
      {problem && <StatusMessage kind="error" text={t(`add.${problem}`)} />}
      {success}
      <div className="actions">
        <button className="button" value="submit" disabled={busy}>
          {problem === 'network' ? t('retry') : t('add.send')}
        </button>
        {canPublish && (
          <button className="button" value="publish" disabled={busy}>
            {t('add.button')}
          </button>
        )}
      </div>
    </form>
  )
}

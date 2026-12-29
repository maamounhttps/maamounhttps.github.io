import { useState, type FormEvent } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { LoadView } from '../components/LoadView'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { loadSubjects, publishDocument, type PublishResult } from '../library/api'
import { findFileProblem, sha256, type FileProblem } from '../library/fileCheck'
import { academicYearOf } from '../library/naming'
import {
  DOC_TYPES,
  SHARING_BASES,
  type DocType,
  type SharingBasis,
  type Subject,
} from '../library/types'

export function AddDocument({ userId }: { userId: string }) {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadSubjects, '')

  return (
    <section>
      <Breadcrumb links={[]} />
      <h1>{t('add.title')}</h1>
      <p>{t('add.text')}</p>
      <LoadView result={result} reload={reload}>
        {(subjects) => <AddForm userId={userId} subjects={subjects} />}
      </LoadView>
    </section>
  )
}

type Problem = FileProblem | Extract<PublishResult, { problem: string }>['problem']

function AddForm({ userId, subjects }: { userId: string; subjects: Subject[] }) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [fileInput, setFileInput] = useState(0)
  const [subjectId, setSubjectId] = useState('')
  const [type, setType] = useState<DocType | ''>('')
  const [number, setNumber] = useState('')
  const [title, setTitle] = useState('')
  const [year, setYear] = useState(() => academicYearOf(new Date()))
  const [hasSolution, setHasSolution] = useState(false)
  const [basis, setBasis] = useState<SharingBasis | ''>('')
  const [allowed, setAllowed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [publishedId, setPublishedId] = useState<string | null>(null)

  const thisYear = Number(academicYearOf(new Date()).slice(0, 4))
  const years = Array.from({ length: 8 }, (_, i) => `${thisYear - i}-${thisYear - i + 1}`)

  /** Returns what went wrong, or the new document's id. */
  async function send(): Promise<PublishResult | { problem: FileProblem }> {
    if (!file || !type || !basis) return { problem: 'refused' }
    const fileProblem = await findFileProblem(file)
    if (fileProblem) return { problem: fileProblem }

    let pageCount: number
    try {
      const { openPdf } = await import('../library/pdf')
      const pdf = await openPdf(file)
      pageCount = pdf.numPages
      await pdf.loadingTask.destroy()
    } catch {
      return { problem: 'notPdf' }
    }

    return publishDocument(
      userId,
      file,
      { hash: await sha256(file), pageCount },
      {
        subjectId,
        type,
        number: number === '' ? null : Number(number),
        title: title.trim(),
        academicYear: year,
        hasSolution,
        sharingBasis: basis,
      },
    )
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    setPublishedId(null)
    const result = await send().catch(() => ({ problem: 'failed' as const }))
    setBusy(false)

    if ('problem' in result) {
      setProblem(result.problem)
      return
    }
    // Ready for the next document of the same series: only the file part is cleared.
    setPublishedId(result.id)
    setFile(null)
    setFileInput((n) => n + 1)
    setNumber('')
    setTitle('')
    setAllowed(false)
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)}>
      <div className="field">
        <label htmlFor="add-file">{t('add.file')}</label>
        <input
          key={fileInput}
          id="add-file"
          type="file"
          accept="application/pdf,.pdf"
          required
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </div>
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
          type="checkbox"
          required
          checked={allowed}
          onChange={(event) => setAllowed(event.target.checked)}
        />
        {t('add.allowed')}
      </label>

      {problem && <StatusMessage kind="error" text={t(`add.${problem}`)} />}
      {publishedId && (
        <StatusMessage kind="info" text={t('add.done')}>
          <a href={linkTo('d', publishedId)}>{t('add.open')}</a>
        </StatusMessage>
      )}
      <button className="button" disabled={busy}>
        {busy ? t('add.busy') : t('add.button')}
      </button>
    </form>
  )
}

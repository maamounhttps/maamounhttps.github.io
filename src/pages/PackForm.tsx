import { useState, type SubmitEvent } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { LoadView } from '../components/LoadView'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { needsShareMenu } from '../lib/install'
import { goTo, linkTo } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { loadSubject, loadSubjectFiles } from '../library/api'
import { fileSize, yearsOf } from '../library/naming'
import { DOC_TYPES, type Subject } from '../library/types'
import { chooseDocuments, missingFrom, totalSize } from '../packs/choose'
import { readPacks, type PackDocument, type SavedPack } from '../packs/db'
import { createPack, type PackProblem } from '../packs/packs'
import { NotFound } from './NotFound'

interface FormData {
  subject: Subject
  documents: PackDocument[]
  /** The pack that this subject already has. */
  old: SavedPack | null
}

async function loadForm(slug: string): Promise<FormData | null> {
  const subject = await loadSubject(slug)
  if (!subject) return null
  const [documents, packs] = await Promise.all([loadSubjectFiles(subject.id), readPacks()])
  return { subject, documents, old: packs.find((pack) => pack.id === subject.id) ?? null }
}

/** What to keep offline for one subject. The size is shown before anything is downloaded. */
export default function PackForm({ slug, userId }: { slug: string; userId: string }) {
  const { result, reload } = useLoad(loadForm, slug)
  return (
    <LoadView result={result} reload={reload}>
      {(data) => (data ? <Form {...data} userId={userId} /> : <NotFound />)}
    </LoadView>
  )
}

function Form({ subject, documents, old, userId }: FormData & { userId: string }) {
  const { t, language } = useI18n()
  const [types, setTypes] = useState(old?.types ?? [...DOC_TYPES])
  const [year, setYear] = useState(old?.year ?? '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<PackProblem | null>(null)

  const chosen = chooseDocuments(documents, types, year)
  const missing = missingFrom({ documents: chosen, saved: old?.saved ?? [] })
  const size = (list: PackDocument[]) => fileSize(totalSize(list), language)
  const years = yearsOf(documents)
  if (year !== '' && !years.includes(year)) years.push(year)

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    const failure = await createPack({
      id: subject.id,
      user_id: userId,
      subject_name: subject.name,
      slug: subject.slug,
      types,
      year,
      completed_at: old?.completed_at ?? null,
      documents: chosen,
    })
    if (failure === null) {
      goTo(linkTo('packs', subject.id))
      return
    }
    setBusy(false)
    setProblem(failure)
  }

  return (
    <section>
      <Breadcrumb links={[{ href: linkTo('s', subject.slug), label: subject.name }]} />
      <h1>{t('packs.make')}</h1>
      <p>{t('packs.makeHelp')}</p>
      {needsShareMenu() && <StatusMessage kind="info" text={t('packs.apple')} />}
      <form onSubmit={(event) => void handleSubmit(event)}>
        <fieldset>
          <legend>{t('packs.types')}</legend>
          {DOC_TYPES.map((type) => {
            const ofType = chooseDocuments(documents, [type], year)
            return (
              <label className="check" key={type}>
                <input
                  type="checkbox"
                  checked={types.includes(type)}
                  onChange={(event) =>
                    setTypes(
                      DOC_TYPES.filter((item) =>
                        item === type ? event.target.checked : types.includes(item),
                      ),
                    )
                  }
                />
                <span>
                  {t(`type.${type}`)}{' '}
                  <span className="muted small">
                    {t('packs.summary', { count: String(ofType.length), size: size(ofType) })}
                  </span>
                </span>
              </label>
            )
          })}
        </fieldset>
        <div className="field">
          <label htmlFor="pack-year">{t('doc.year')}</label>
          <select id="pack-year" value={year} onChange={(event) => setYear(event.target.value)}>
            <option value="">{t('packs.allYears')}</option>
            {years.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </div>
        <p role="status">
          <strong>
            {t('packs.toDownload', { count: String(missing.length), size: size(missing) })}
          </strong>
        </p>
        <p className="muted">{t('packs.viewerSize')}</p>
        {problem && <StatusMessage kind="error" text={t(`packs.${problem}`)} />}
        <button className="button" disabled={busy || chosen.length === 0}>
          {t('packs.start')}
        </button>
      </form>
    </section>
  )
}

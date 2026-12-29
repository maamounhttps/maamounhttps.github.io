import { lazy, Suspense, useRef, useState, type ReactNode } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { LoadView } from '../components/LoadView'
import { ReportForm } from '../components/ReportForm'
import { ReviewPanel } from '../components/ReviewPanel'
import { StatusLabel } from '../components/StatusLabel'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { fetchFile, loadDocument } from '../library/api'
import { downloadName, fileSize } from '../library/naming'
import type { DocumentDetails } from '../library/types'

// The PDF viewer is heavy, so it is downloaded only when someone opens a preview.
const loadPdfPreview = () => import('../components/PdfPreview')
const PdfPreview = lazy(loadPdfPreview)

export function DocumentPage({ id, isReviewer }: { id: string; isReviewer: boolean }) {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadDocument, id)
  const [decided, setDecided] = useState(false)

  return (
    <>
      {decided && (
        <StatusMessage kind="info" text={t('review.done')}>
          <a href={linkTo('review')}>{t('review.back')}</a>
        </StatusMessage>
      )}
      <LoadView result={result} reload={reload}>
        {(doc) =>
          doc ? (
            <Details doc={doc}>
              {isReviewer && (
                <ReviewPanel
                  doc={doc}
                  onDecided={() => {
                    setDecided(true)
                    reload()
                    window.scrollTo(0, 0)
                  }}
                  onReload={reload}
                />
              )}
            </Details>
          ) : (
            <section>
              <Breadcrumb links={[]} />
              <h1>{t('notFound.title')}</h1>
              <p>{t('doc.notFound')}</p>
            </section>
          )
        }
      </LoadView>
    </>
  )
}

function Details({ doc, children }: { doc: DocumentDetails; children: ReactNode }) {
  const { t, language } = useI18n()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [preview, setPreview] = useState<Blob | null>(null)
  // Kept after the first use: preview then download costs one download, not two.
  const file = useRef<Blob | null>(null)
  // The admin can delete the file of these documents to free space.
  const isFinished = ['rejected', 'archived', 'hidden'].includes(doc.status)
  const size = fileSize(doc.file_size, language)

  async function withFile(action: (blob: Blob) => void | Promise<void>) {
    setFailed(false)
    setBusy(true)
    try {
      file.current ??= await fetchFile(doc.file_path)
      await action(file.current)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }

  async function openPreview(blob: Blob) {
    await loadPdfPreview() // if this download fails, the message below is shown
    setPreview(blob)
  }

  function save(blob: Blob) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = downloadName(doc)
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const rows: [string, string][] = [
    [t('doc.type'), t(`type.${doc.type}`)],
    ...(doc.number === null ? [] : [[t('doc.number'), String(doc.number)] as [string, string]]),
    [t('doc.year'), doc.academic_year],
    [t('doc.solutionLabel'), doc.has_solution ? t('doc.solution') : t('doc.noSolution')],
    [t('doc.size'), size],
    ...(doc.page_count === null
      ? []
      : [[t('doc.pages'), String(doc.page_count)] as [string, string]]),
    [t('doc.version'), String(doc.version)],
    [t('doc.basis'), t(`basis.${doc.sharing_basis}`)],
    ...(doc.contributor
      ? [[t('doc.contributor'), doc.contributor.display_name] as [string, string]]
      : []),
  ]

  return (
    <article className="wide">
      <Breadcrumb
        links={[
          { href: linkTo('s', doc.subject.slug), label: doc.subject.name },
          {
            href: linkTo('s', doc.subject.slug, doc.type),
            label: t(`type.${doc.type}`),
          },
          {
            href: linkTo('s', doc.subject.slug, doc.type, doc.academic_year),
            label: doc.academic_year,
          },
        ]}
      />
      <h1>{doc.title}</h1>
      {doc.status !== 'approved' && <StatusLabel status={doc.status} />}

      <div className="actions">
        <button
          type="button"
          className="button"
          disabled={busy || preview !== null}
          onClick={() => void withFile(openPreview)}
        >
          {t('doc.preview', { size })}
        </button>
        <button
          type="button"
          className="button-second"
          disabled={busy}
          onClick={() => void withFile(save)}
        >
          {t('doc.download')}
        </button>
      </div>
      <p role="status" className="muted">
        {busy && t('doc.fetching')}
      </p>
      {failed && (
        <StatusMessage kind="error" text={isFinished ? t('doc.fileGone') : t('doc.fileError')} />
      )}

      <div className={preview ? 'document document-open' : 'document'}>
        {preview && (
          <Suspense fallback={<p className="muted">{t('loading')}</p>}>
            <PdfPreview file={preview} />
          </Suspense>
        )}
        <div>
          <dl className="details">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {doc.status === 'approved' && (
            <>
              <p>
                <a href={linkTo('replace', doc.id)}>{t('doc.better')}</a>
              </p>
              <ReportForm documentId={doc.id} />
            </>
          )}
          {children}
        </div>
      </div>
    </article>
  )
}

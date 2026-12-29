import { lazy, useState } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { LazyPage } from '../components/LazyPage'
import { LoadView } from '../components/LoadView'
import { PackCard } from '../components/PackCard'
import { StatusMessage } from '../components/StatusMessage'
import { useI18n } from '../i18n/useI18n'
import { needsShareMenu } from '../lib/install'
import { goTo, linkTo, type Route } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { DOC_TYPES } from '../library/types'
import { openDocument, type SavedPack } from '../packs/db'
import { removePack, usePacks } from '../packs/packs'

const PdfPreview = lazy(() => import('../components/PdfPreview'))

interface Props {
  route: Extract<Route, { page: 'packs' | 'pack' | 'packDocument' }>
  /** Null when the session could not be checked, for example in airplane mode. */
  userId: string | null
}

/** The offline packs. These pages never need the network. */
export default function Packs({ route, userId }: Props) {
  const { t } = useI18n()
  const { packs } = usePacks()
  if (!packs) {
    return (
      <p role="status" className="muted">
        {t('loading')}
      </p>
    )
  }
  // The packs of another account are being deleted: never show them.
  const mine = packs.filter((pack) => userId === null || pack.user_id === userId)
  if (route.page === 'packs') return <PackList packs={mine} />
  const pack = mine.find((item) => item.id === route.id)
  if (!pack) return <NoPack />
  if (route.page === 'pack') return <PackPage key={pack.id} pack={pack} />
  return <PackReader key={route.documentId} pack={pack} documentId={route.documentId} />
}

function PackList({ packs }: { packs: SavedPack[] }) {
  const { t } = useI18n()
  return (
    <section>
      <Breadcrumb links={[]} />
      <h1>{t('packs.title')}</h1>
      <p>{t('packs.help')}</p>
      {needsShareMenu() && <StatusMessage kind="info" text={t('packs.apple')} />}
      {packs.length === 0 && (
        <div className="empty">
          <h2>{t('packs.emptyTitle')}</h2>
          <p>{t('packs.emptyText')}</p>
        </div>
      )}
      <ul className="mine">
        {packs.map((pack) => (
          <li key={pack.id}>
            <h2>
              <a href={linkTo('packs', pack.id)}>{pack.subject_name}</a>
            </h2>
            <PackCard pack={pack} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function PackPage({ pack }: { pack: SavedPack }) {
  const { t } = useI18n()
  const [sure, setSure] = useState(false)
  const [failed, setFailed] = useState(false)

  async function remove() {
    if (!sure) {
      setSure(true)
      return
    }
    try {
      await removePack(pack.id)
      goTo(linkTo('packs'))
    } catch {
      setFailed(true)
    }
  }

  return (
    <section>
      <Breadcrumb links={[{ href: linkTo('packs'), label: t('packs.title') }]} />
      <h1>{pack.subject_name}</h1>
      <PackCard pack={pack} />
      {DOC_TYPES.map((type) => {
        const documents = pack.documents.filter((doc) => doc.type === type)
        if (documents.length === 0) return null
        return (
          <section key={type}>
            <h2>{t(`type.${type}`)}</h2>
            <ul className="folders">
              {documents.map((doc) => {
                const isHere = pack.saved.includes(doc.file_path)
                const line = (
                  <>
                    <span className="document-code">
                      {t(`type.${doc.type}`)}
                      {doc.number !== null && ` ${doc.number}`}
                    </span>
                    <span>
                      <span className="document-title">{doc.title}</span>
                      <span className="muted small">
                        <span className="nowrap">{doc.academic_year}</span>
                        {doc.has_solution && `, ${t('doc.solution').toLowerCase()}`}
                        {!isHere && `, ${t('packs.notHere')}`}
                      </span>
                    </span>
                  </>
                )
                return (
                  <li key={doc.id}>
                    {isHere ? (
                      <a className="document-row" href={linkTo('packs', pack.id, doc.id)}>
                        {line}
                      </a>
                    ) : (
                      <div className="document-row">{line}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      <div className="mine-actions">
        <a href={linkTo('offline', pack.slug)}>{t('packs.change')}</a>
        <button type="button" className="button-quiet" onClick={() => void remove()}>
          {t(sure ? 'packs.confirmDelete' : 'packs.delete')}
        </button>
      </div>
      {failed && <StatusMessage kind="error" text={t('packs.storage')} />}
    </section>
  )
}

function PackReader({ pack, documentId }: { pack: SavedPack; documentId: string }) {
  const { t } = useI18n()
  const { result, reload } = useLoad(openDocument, `${pack.id}/${documentId}`)
  return (
    <article className="wide">
      <Breadcrumb
        links={[
          { href: linkTo('packs'), label: t('packs.title') },
          { href: linkTo('packs', pack.id), label: pack.subject_name },
        ]}
      />
      <LoadView result={result} reload={reload}>
        {(opened) =>
          opened ? (
            <>
              <h1>{opened.doc.title}</h1>
              <LazyPage>
                <PdfPreview file={opened.file} />
              </LazyPage>
            </>
          ) : (
            <>
              <h1>{t('notFound.title')}</h1>
              <p>{t('packs.fileGone')}</p>
            </>
          )
        }
      </LoadView>
    </article>
  )
}

function NoPack() {
  const { t } = useI18n()
  return (
    <section>
      <Breadcrumb links={[{ href: linkTo('packs'), label: t('packs.title') }]} />
      <h1>{t('notFound.title')}</h1>
      <p>{t('packs.packGone')}</p>
    </section>
  )
}

import { Breadcrumb } from '../components/Breadcrumb'
import { DocumentRow } from '../components/DocumentRow'
import { LoadView } from '../components/LoadView'
import { useI18n } from '../i18n/useI18n'
import { linkTo, linkToAdd, linkToWanted, type Prefill } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { loadSubjectFolder } from '../library/api'
import { yearsOf } from '../library/naming'
import { DOC_TYPES, type DocType } from '../library/types'
import { NotFound } from './NotFound'

interface Props {
  slug: string
  type?: DocType
  year?: string
}

/**
 * Three levels of folders: types, then years, then documents.
 * One page for the three, so the documents are loaded once and opening a folder is instant.
 */
export function SubjectPage({ slug, type, year }: Props) {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadSubjectFolder, slug)

  return (
    <LoadView result={result} reload={reload}>
      {(folder) => {
        if (!folder) return <NotFound />
        const { subject, documents } = folder

        if (!type) {
          return (
            <section>
              <Breadcrumb links={[]} />
              <h1>{subject.name}</h1>
              <ul className="folders">
                {DOC_TYPES.map((docType) => {
                  const count = documents.filter((doc) => doc.type === docType).length
                  return (
                    <li key={docType}>
                      <a href={linkTo('s', slug, docType)}>
                        {t(`type.${docType}`)}
                        <span className="muted">{t('folder.count', { count: String(count) })}</span>
                      </a>
                    </li>
                  )
                })}
              </ul>
              {documents.length > 0 && (
                <p>
                  <a className="button-second" href={linkTo('offline', slug)}>
                    {t('packs.make')}
                  </a>
                </p>
              )}
            </section>
          )
        }

        const ofType = documents.filter((doc) => doc.type === type)
        const subjectLink = { href: linkTo('s', slug), label: subject.name }

        if (!year) {
          return (
            <section>
              <Breadcrumb links={[subjectLink]} />
              <h1>{t(`type.${type}`)}</h1>
              {ofType.length === 0 ? (
                <EmptyFolder
                  what={`${subject.name}, ${t(`type.${type}`)}`}
                  folder={{ subject: slug, type }}
                />
              ) : (
                <ul className="folders">
                  {yearsOf(ofType).map((docYear) => {
                    const count = ofType.filter((doc) => doc.academic_year === docYear).length
                    return (
                      <li key={docYear}>
                        <a href={linkTo('s', slug, type, docYear)}>
                          {docYear}
                          <span className="muted">
                            {t('folder.count', { count: String(count) })}
                          </span>
                        </a>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )
        }

        const ofYear = ofType.filter((doc) => doc.academic_year === year)
        const typeLink = {
          href: linkTo('s', slug, type),
          label: t(`type.${type}`),
        }
        return (
          <section>
            <Breadcrumb links={[subjectLink, typeLink]} />
            <h1>{year}</h1>
            {ofYear.length === 0 ? (
              <EmptyFolder
                what={`${subject.name}, ${t(`type.${type}`)}, ${year}`}
                folder={{ subject: slug, type, year }}
              />
            ) : (
              <ul className="folders">
                {ofYear.map((doc) => (
                  <DocumentRow key={doc.id} doc={doc} />
                ))}
              </ul>
            )}
          </section>
        )
      }}
    </LoadView>
  )
}

function EmptyFolder({ what, folder }: { what: string; folder: Prefill }) {
  const { t } = useI18n()
  return (
    <div className="empty">
      <h2>{t('folder.emptyTitle')}</h2>
      <p>{t('folder.emptyText', { what })}</p>
      <div className="actions">
        <a className="button" href={linkToAdd(folder)}>
          {t('home.add')}
        </a>
        <a className="button-second" href={linkToWanted(folder)}>
          {t('wanted.ask')}
        </a>
      </div>
    </div>
  )
}

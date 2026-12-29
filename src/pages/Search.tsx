import { useEffect, useState } from 'react'
import { Breadcrumb } from '../components/Breadcrumb'
import { LoadView } from '../components/LoadView'
import { useI18n } from '../i18n/useI18n'
import { linkTo, linkToSearch, linkToWanted, parseRoute } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { loadPublished } from '../library/api'
import { yearsOf } from '../library/naming'
import {
  NO_FILTERS,
  searchDocuments,
  type FoundDocument,
  type SearchFilters,
} from '../library/search'
import { DOC_TYPES, type DocType } from '../library/types'

/** The documents are loaded once, then every search is instant and uses no data. */
export default function Search({ filters: first }: { filters: SearchFilters }) {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadPublished, '')
  const [filters, setFilters] = useState(first)

  // Keeps the filters in the address, so that "back" and shared links work.
  // It waits until the person stops typing, and adds no step to the history.
  useEffect(() => {
    const timer = setTimeout(() => {
      // Perhaps the person just opened another page, and this one is about to close.
      if (parseRoute(window.location.hash).page !== 'search') return
      window.history.replaceState(window.history.state, '', linkToSearch(filters))
    }, 300)
    return () => clearTimeout(timer)
  }, [filters])

  // Somebody opened another search link while this page was open.
  useEffect(() => {
    function onHashChange() {
      const route = parseRoute(window.location.hash)
      if (route.page === 'search') setFilters(route.filters)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  return (
    <section>
      <Breadcrumb links={[]} />
      <h1>{t('search.title')}</h1>
      <LoadView result={result} reload={reload}>
        {(documents) => (
          <Results
            documents={documents}
            filters={filters}
            change={(update) => setFilters((current) => ({ ...current, ...update }))}
          />
        )}
      </LoadView>
    </section>
  )
}

interface ResultsProps {
  documents: FoundDocument[]
  filters: SearchFilters
  change: (update: Partial<SearchFilters>) => void
}

function Results({ documents, filters, change }: ResultsProps) {
  const { t } = useI18n()
  const subjects = new Map(documents.map((doc) => [doc.subject.slug, doc.subject.name]))
  const found = searchDocuments(documents, filters)

  return (
    <>
      <form role="search" onSubmit={(event) => event.preventDefault()}>
        <div className="field">
          <label htmlFor="search-q">{t('search.words')}</label>
          <input
            id="search-q"
            type="search"
            maxLength={100}
            value={filters.q}
            onChange={(event) => change({ q: event.target.value })}
          />
        </div>
        <div className="filters">
          <div className="field">
            <label htmlFor="search-subject">{t('add.subject')}</label>
            <select
              id="search-subject"
              value={filters.subject}
              onChange={(event) => change({ subject: event.target.value })}
            >
              <option value="">{t('search.all')}</option>
              {[...subjects].map(([slug, name]) => (
                <option key={slug} value={slug}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="search-type">{t('doc.type')}</label>
            <select
              id="search-type"
              value={filters.type}
              onChange={(event) => change({ type: event.target.value as DocType | '' })}
            >
              <option value="">{t('search.all')}</option>
              {DOC_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`type.${type}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="search-year">{t('doc.year')}</label>
            <select
              id="search-year"
              value={filters.year}
              onChange={(event) => change({ year: event.target.value })}
            >
              <option value="">{t('search.all')}</option>
              {yearsOf(documents).map((year) => (
                <option key={year}>{year}</option>
              ))}
            </select>
          </div>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={filters.solution}
            onChange={(event) => change({ solution: event.target.checked })}
          />
          {t('search.solution')}
        </label>
      </form>

      <p role="status">{t('search.count', { count: String(found.length) })}</p>
      {found.length === 0 ? (
        <div className="empty">
          <h2>{t('search.emptyTitle')}</h2>
          <p>{t('search.emptyText')}</p>
          <button type="button" className="button" onClick={() => change(NO_FILTERS)}>
            {t('search.clear')}
          </button>
          <p>
            <a
              href={linkToWanted({
                ...(filters.subject && { subject: filters.subject }),
                ...(filters.type && { type: filters.type }),
                ...(filters.year && { year: filters.year }),
              })}
            >
              {t('wanted.ask')}
            </a>
          </p>
        </div>
      ) : (
        <ul className="folders">
          {found.map((doc) => (
            <li key={doc.id}>
              <a href={linkTo('d', doc.id)}>
                <span>
                  {doc.title}
                  <br />
                  <span className="muted">
                    {doc.subject.name}, {t(`type.${doc.type}`)}
                    {doc.number !== null && ` ${doc.number}`}, {doc.academic_year}
                  </span>
                </span>
                {doc.has_solution && <span className="muted">{t('doc.solution')}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

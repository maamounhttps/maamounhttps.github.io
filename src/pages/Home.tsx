import { InstallHint } from '../components/InstallHint'
import { LoadView } from '../components/LoadView'
import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { loadSubjects } from '../library/api'
import { countOpenRequests } from '../library/requests'
import { loadReviewQueue } from '../library/review'

export function Home({ isReviewer, isAdmin }: { isReviewer: boolean; isAdmin: boolean }) {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadSubjects, '')

  return (
    <section>
      <h1>{t('home.title')}</h1>
      <nav className="shortcuts">
        <a href={linkTo('search')}>{t('search.title')}</a>
        <a href={linkTo('add')}>{t('home.add')}</a>
        <a href={linkTo('mine')}>{t('mine.title')}</a>
        <WantedLink />
        {isReviewer && <ReviewLink />}
        {isAdmin && <a href={linkTo('admin')}>{t('admin.title')}</a>}
      </nav>
      <LoadView result={result} reload={reload}>
        {(subjects) => {
          if (subjects.length === 0) {
            return (
              <div className="empty">
                <h2>{t('home.emptyTitle')}</h2>
                <p>{t('home.emptyText')}</p>
              </div>
            )
          }
          const semesters = [...new Set(subjects.map((subject) => subject.semester))]
          return semesters.map((semester) => (
            <section key={semester}>
              <h2>{t('home.semester', { number: String(semester) })}</h2>
              <ul className="folders">
                {subjects
                  .filter((subject) => subject.semester === semester)
                  .map((subject) => (
                    <li key={subject.id}>
                      <a href={linkTo('s', subject.slug)}>
                        {subject.name}
                        {subject.hidden && <span className="muted">({t('home.hidden')})</span>}
                      </a>
                    </li>
                  ))}
              </ul>
            </section>
          ))
        }}
      </LoadView>
      <InstallHint />
    </section>
  )
}

/** The link works even if the number could not be loaded. */
function ReviewLink() {
  const { t } = useI18n()
  const { result } = useLoad(loadReviewQueue, '')
  const waiting =
    result.status === 'ready' ? result.data.documents.length + result.data.reports.length : null
  return (
    <a href={linkTo('review')}>
      {t('review.title')}
      {waiting !== null && ` (${waiting})`}
    </a>
  )
}

function WantedLink() {
  const { t } = useI18n()
  const { result } = useLoad(countOpenRequests, '')
  return (
    <a href={linkTo('wanted')}>
      {t('wanted.title')}
      {result.status === 'ready' && ` (${result.data})`}
    </a>
  )
}

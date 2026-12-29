import { InstallHint } from '../components/InstallHint'
import { LoadView } from '../components/LoadView'
import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import { useLoad } from '../lib/useLoad'
import { loadSubjects } from '../library/api'
import { countOpenRequests } from '../library/requests'
import { loadReviewQueue } from '../library/review'

/** The number of cover colours in tokens.css. */
const COVERS = 8

export function Home({ isReviewer, isAdmin }: { isReviewer: boolean; isAdmin: boolean }) {
  const { t } = useI18n()
  const { result, reload } = useLoad(loadSubjects, '')

  return (
    <section className="wide">
      <h1>{t('home.heading')}</h1>
      <div className="shortcuts">
        <WantedLink />
        {isReviewer && <ReviewLink />}
        {isAdmin && <a href={linkTo('admin')}>{t('admin.title')}</a>}
      </div>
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
              <ul className="covers">
                {subjects.map(
                  // The colour comes from the place in the whole list, so two neighbours differ.
                  (subject, index) =>
                    subject.semester === semester && (
                      <li key={subject.id}>
                        <a
                          className={`cover cover-${(index % COVERS) + 1}`}
                          href={linkTo('s', subject.slug)}
                        >
                          <span className="cover-label">
                            {subject.name}
                            {subject.hidden && (
                              <span className="cover-note">({t('home.hidden')})</span>
                            )}
                          </span>
                        </a>
                      </li>
                    ),
                )}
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

import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import type { DocumentSummary } from '../library/types'

/** One line of a list: "TD 3" first, because that is what a student looks for. */
export function DocumentRow({ doc, subject }: { doc: DocumentSummary; subject?: string }) {
  const { t } = useI18n()
  return (
    <li>
      <a className="document-row" href={linkTo('d', doc.id)}>
        <span className="document-code">
          {t(`type.${doc.type}`)}
          {doc.number !== null && ` ${doc.number}`}
        </span>
        <span>
          <span className="document-title">{doc.title}</span>
          <span className="muted small">
            {subject && `${subject}, `}
            <span className="nowrap">{doc.academic_year}</span>
            {doc.has_solution && `, ${t('doc.solution').toLowerCase()}`}
          </span>
        </span>
      </a>
    </li>
  )
}

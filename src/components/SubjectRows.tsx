import { useId } from 'react'
import { useI18n } from '../i18n/useI18n'
import { MAX_SUBJECTS, type ProposedSubject } from '../library/proposals'

interface FieldsProps {
  subject: ProposedSubject
  onChange: (subject: ProposedSubject) => void
  required?: boolean
}

/** The name and the semester of one subject. */
export function SubjectFields({ subject, onChange, required = false }: FieldsProps) {
  const { t } = useI18n()
  const id = useId()
  return (
    <div className="subject-row">
      <div className="field">
        <label htmlFor={`${id}-name`}>{t('propose.subjectName')}</label>
        <input
          id={`${id}-name`}
          required={required}
          maxLength={80}
          value={subject.name}
          onChange={(event) => onChange({ ...subject, name: event.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-semester`}>{t('admin.semester')}</label>
        <select
          id={`${id}-semester`}
          value={subject.semester}
          onChange={(event) => onChange({ ...subject, semester: Number(event.target.value) })}
        >
          {[1, 2, 3, 4, 5, 6].map((number) => (
            <option key={number}>{number}</option>
          ))}
        </select>
      </div>
    </div>
  )
}

/** The subjects of a new class. An empty line is ignored, so nothing needs a "delete" button. */
export function SubjectRows(props: {
  subjects: ProposedSubject[]
  onChange: (subjects: ProposedSubject[]) => void
}) {
  const { t } = useI18n()
  const { subjects, onChange } = props
  return (
    <fieldset>
      <legend>{t('propose.subjects')}</legend>
      <p className="muted small">{t('propose.subjectsHelp')}</p>
      {subjects.map((subject, index) => (
        // Lines are only added at the end, so their place identifies them.
        <SubjectFields
          key={index}
          subject={subject}
          onChange={(changed) => onChange(subjects.map((old, i) => (i === index ? changed : old)))}
        />
      ))}
      {subjects.length < MAX_SUBJECTS && (
        <button
          type="button"
          className="button-second"
          onClick={() =>
            onChange([...subjects, { name: '', semester: subjects.at(-1)?.semester ?? 1 }])
          }
        >
          {t('propose.addRow')}
        </button>
      )}
    </fieldset>
  )
}

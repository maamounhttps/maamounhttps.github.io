import { useId } from 'react'
import { useI18n } from '../i18n/useI18n'

const RULES = [1, 2, 3, 4, 5, 6] as const
export const MIN_REASON = 3

interface Props {
  value: string
  onChange: (reason: string) => void
  disabled: boolean
}

/** The reason that the sender will read: one ready-made text per rule, plus free text. */
export function ReasonField({ value, onChange, disabled }: Props) {
  const { t } = useI18n()
  const id = useId()
  return (
    <>
      <div className="field">
        <label htmlFor={`${id}-ready`}>{t('review.ready')}</label>
        {/* Always shows the first line: choosing a text only adds it below. */}
        <select
          id={`${id}-ready`}
          value=""
          disabled={disabled}
          onChange={(event) =>
            onChange([value.trim(), event.target.value].filter(Boolean).join('\n'))
          }
        >
          <option value="">{t('add.choose')}</option>
          {RULES.map((rule) => (
            <option key={rule} value={t(`reason.${rule}`)}>
              {t(`reason.${rule}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-text`}>{t('review.reason')}</label>
        <textarea
          id={`${id}-text`}
          rows={4}
          maxLength={1000}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </>
  )
}

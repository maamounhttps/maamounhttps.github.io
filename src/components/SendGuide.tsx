import type { ReactNode } from 'react'
import { useI18n } from '../i18n/useI18n'

const SHEET = <rect x="14" y="8" width="20" height="28" rx="1" />

/** One small drawing per step. They repeat the text, so screen readers skip them. */
const DRAWINGS: ReactNode[] = [
  <g key="1">
    <path d="M12 30 L18 14 H34 L36 30 Z" />
    <path d="M6 36 H42" />
  </g>,
  <g key="2">
    <circle cx="24" cy="24" r="8" />
    <path d="M24 6 V11 M24 37 V42 M6 24 H11 M37 24 H42 M11 11 L15 15 M33 33 L37 37 M37 11 L33 15 M15 33 L11 37" />
  </g>,
  <g key="3">
    {SHEET}
    <path d="M22 36 L34 18 V36 Z" fill="currentColor" />
    <path d="M8 42 L40 6" />
  </g>,
  <g key="4">
    {SHEET}
    <path d="M18 23 L22 28 L30 17" />
  </g>,
  <g key="5">
    <path d="M8 14 H20 L23 18 H40 V36 H8 Z" />
    <path d="M14 27 H34" />
  </g>,
  <g key="6">
    <path d="M24 34 V10 M15 19 L24 10 L33 19" />
    <path d="M10 40 H38" />
  </g>,
]

const STEPS = [1, 2, 3, 4, 5, 6] as const

export function PhotoGuide() {
  const { t } = useI18n()
  return (
    <details className="guide">
      <summary>{t('guide.title')}</summary>
      <ol>
        {STEPS.map((step) => (
          <li key={step}>
            <svg viewBox="0 0 48 48" aria-hidden="true">
              {DRAWINGS[step - 1]}
            </svg>
            <span>{t(`guide.${step}`)}</span>
          </li>
        ))}
      </ol>
    </details>
  )
}

export function Rules() {
  const { t } = useI18n()
  return (
    <section>
      <h2>{t('rules.title')}</h2>
      <ol className="rules">
        {STEPS.map((rule) => (
          <li key={rule}>{t(`rules.${rule}`)}</li>
        ))}
      </ol>
    </section>
  )
}

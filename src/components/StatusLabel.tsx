import { useI18n } from '../i18n/useI18n'
import type { Status } from '../library/types'

const SYMBOLS: Record<Status, string> = {
  pending: '…',
  needs_changes: '!',
  approved: '✓',
  rejected: '✕',
  archived: '↻',
  hidden: '–',
}

/** The status in words, with a symbol. Never by colour alone. */
export function StatusLabel({ status }: { status: Status }) {
  const { t } = useI18n()
  return (
    <p className="status-label">
      <span aria-hidden="true">{SYMBOLS[status]}</span> {t(`status.${status}`)}
    </p>
  )
}

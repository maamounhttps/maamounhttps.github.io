import { useI18n } from '../i18n/useI18n'
import { fileSize } from '../library/naming'
import { missingFrom, totalSize } from '../packs/choose'
import type { SavedPack } from '../packs/db'
import { downloadPack, stopDownload, usePacks } from '../packs/packs'
import { StatusMessage } from './StatusMessage'

/** The state of one pack: complete or not, its size, its date, and the download button. */
export function PackCard({ pack }: { pack: SavedPack }) {
  const { t, language } = useI18n()
  const { downloading, problem } = usePacks()
  const missing = missingFrom(pack)
  const total = totalSize(pack.documents)
  const here = total - totalSize(missing)
  const size = (bytes: number) => fileSize(bytes, language)
  const isDownloading = downloading === pack.id
  const isComplete = missing.length === 0

  return (
    <>
      <p className="status-label" role="status">
        <span aria-hidden="true">{isDownloading ? '…' : isComplete ? '✓' : '!'}</span>{' '}
        {isDownloading
          ? t('packs.downloading', { done: size(here), total: size(total) })
          : isComplete
            ? t('packs.ready')
            : t('packs.incomplete', {
                count: String(missing.length),
                size: size(totalSize(missing)),
              })}
      </p>
      {isDownloading && (
        <progress value={here} max={total} aria-label={t('packs.progress')}></progress>
      )}
      <p className="muted small">
        {t('packs.summary', { count: String(pack.documents.length), size: size(total) })}
        {`, ${pack.year || t('packs.allYears').toLowerCase()}`}
        {pack.completed_at &&
          `, ${t('packs.date', { date: new Date(pack.completed_at).toLocaleDateString(language) })}`}
      </p>
      {problem?.packId === pack.id && (
        <StatusMessage kind="error" text={t(`packs.${problem.kind}`)} />
      )}
      <p>
        {isDownloading ? (
          <button type="button" className="button-second" onClick={stopDownload}>
            {t('packs.stop')}
          </button>
        ) : (
          <button
            type="button"
            className="button-second"
            disabled={downloading !== null}
            aria-label={t('admin.actionOn', {
              action: t(isComplete ? 'packs.update' : 'packs.continue'),
              name: pack.subject_name,
            })}
            onClick={() => void downloadPack(pack.id)}
          >
            {t(isComplete ? 'packs.update' : 'packs.continue')}
          </button>
        )}
      </p>
    </>
  )
}

import { useI18n } from '../i18n/useI18n'
import { needsShareMenu, useInstall } from '../lib/install'

export function InstallHint() {
  const { t } = useI18n()
  const install = useInstall()
  if (install) {
    return (
      <p>
        <button type="button" className="button-second" onClick={install}>
          {t('install.button')}
        </button>
      </p>
    )
  }
  if (!needsShareMenu()) return null
  return (
    <details className="guide">
      <summary>{t('install.button')}</summary>
      <p>{t('install.apple')}</p>
    </details>
  )
}

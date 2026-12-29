import { useI18n } from '../i18n/useI18n'
import { linkTo } from '../lib/router'
import { usePacks } from '../packs/packs'

/** Under an error message: without a network, the packs still work. */
export function PacksLink() {
  const { t } = useI18n()
  const { packs } = usePacks()
  if (!packs?.length) return null
  return (
    <p>
      <a className="button-second" href={linkTo('packs')}>
        {t('packs.open', { count: String(packs.length) })}
      </a>
    </p>
  )
}

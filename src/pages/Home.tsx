import { useI18n } from '../i18n/useI18n'

export function Home({ email }: { email: string }) {
  const { t } = useI18n()

  return (
    <section>
      <h1>{t('home.title')}</h1>
      <p className="muted">{t('home.signedInAs', { email })}</p>
      <div className="empty">
        <h2>{t('home.emptyTitle')}</h2>
        <p>{t('home.emptyText')}</p>
      </div>
    </section>
  )
}

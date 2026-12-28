import { useI18n } from '../i18n/useI18n'

export function NotFound() {
  const { t } = useI18n()

  return (
    <section>
      <h1>{t('notFound.title')}</h1>
      <p>{t('notFound.text')}</p>
      <a href="#/">{t('notFound.back')}</a>
    </section>
  )
}

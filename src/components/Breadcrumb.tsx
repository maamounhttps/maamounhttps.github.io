import { useI18n } from '../i18n/useI18n'

/** The path back to the home page. The current page is the title, so it is not repeated. */
export function Breadcrumb({ links }: { links: { href: string; label: string }[] }) {
  const { t } = useI18n()
  return (
    <nav aria-label={t('path.label')}>
      <ol className="breadcrumb">
        {[{ href: '#/', label: t('home.title') }, ...links].map((link) => (
          <li key={link.href}>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
      </ol>
    </nav>
  )
}

import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../i18n/useI18n'
import { linkTo, type Route } from '../lib/router'

/** Where Layout leaves a place for the bar. */
export const NAV_PLACE = 'nav'

// Our own drawings, on a 24 x 24 grid. The words next to them carry the meaning.
const ICONS = {
  home: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />,
  search: <path d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20" />,
  add: <path d="M12 5v14M5 12h14" />,
  wanted: <path d="M6 3h12v18H6zM10 9a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6 1V13M12 16v.5" />,
  mine: <path d="M8 3h11v14H8zM5 7v14h11" />,
} satisfies Record<string, ReactNode>

/** At the bottom of a phone, at the top of a computer. Only for members of the class. */
export function NavBar({ page }: { page: Route['page'] }) {
  const { t } = useI18n()
  const place = document.getElementById(NAV_PLACE)
  if (!place) return null

  const links = [
    {
      icon: 'home',
      href: '#/',
      pages: ['home', 'subject', 'document', 'propose', 'offline', 'packs', 'pack', 'packDocument'],
    },
    { icon: 'search', href: linkTo('search'), pages: ['search'] },
    { icon: 'add', href: linkTo('add'), pages: ['add', 'replace', 'resend'] },
    { icon: 'wanted', href: linkTo('wanted'), pages: ['wanted'] },
    { icon: 'mine', href: linkTo('mine'), pages: ['mine'] },
  ] as const

  return createPortal(
    <nav className="nav" aria-label={t('nav.label')}>
      {links.map(({ icon, href, pages }) => (
        <a
          key={icon}
          href={href}
          aria-current={(pages as readonly string[]).includes(page) ? 'page' : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {ICONS[icon]}
          </svg>
          {t(`nav.${icon}`)}
        </a>
      ))}
    </nav>,
    place,
  )
}

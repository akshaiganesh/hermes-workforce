import type { ReactNode } from 'react'
import { Link } from 'react-router'
import css from './ui.module.css'

/** Views of one page. Each has its own address, so going back and sharing a link work. */
export const Tabs = ({ label, tabs }: { label: string; tabs: { to: string; name: ReactNode; current: boolean }[] }) => (
  <nav className={css.tabs} aria-label={label}>
    {tabs.map(t => <Link key={t.to} to={t.to} aria-current={t.current ? 'page' : undefined}>{t.name}</Link>)}
  </nav>
)

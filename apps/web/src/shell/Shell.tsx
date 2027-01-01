import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router'
import { LinkButton } from '../ui/Button.tsx'
import { ConnectionBanner } from './Connection.tsx'
import { Navigation } from './Navigation.tsx'
import css from './Shell.module.css'

export function Shell() {
  const main = useRef<HTMLElement>(null), { pathname } = useLocation(), shown = useRef(pathname)

  // A new page is not a page load here, so move the focus there for keyboard and screen reader users.
  useEffect(() => {
    if (shown.current === pathname) return
    shown.current = pathname
    if (!main.current?.contains(document.activeElement)) main.current?.focus()
  }, [pathname])

  return (
    <div className={css.shell}>
      <a className={css.skip} href="#content" onClick={e => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
      <Navigation />
      <div className={css.column}>
        <header className={css.top}><LinkButton kind="primary" to="/agents/new" aria-current={pathname === '/agents/new' ? 'page' : undefined}>New agent</LinkButton></header>
        <ConnectionBanner />
        <main id="content" ref={main} tabIndex={-1} className={css.main}><Outlet /></main>
      </div>
    </div>
  )
}

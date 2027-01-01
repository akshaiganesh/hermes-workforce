import { useEffect, useMemo, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'
import { PaneContext } from '../parts/pane.tsx'
import { draftAt, groupAt } from '../parts/places.ts'
import { setPrefs, usePrefs } from '../parts/prefs.ts'
import { useRoster } from '../parts/Roster.tsx'
import { Button, LinkButton } from '../ui/Button.tsx'
import { Dialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { ConnectionBanner } from './Connection.tsx'
import { Sidebar } from './Navigation.tsx'
import { Palette, Shortcuts } from './Palette.tsx'
import { useShortcuts } from './useShortcuts.ts'
import css from './Shell.module.css'
import ui from '../ui/ui.module.css'

export function Shell() {
  const main = useRef<HTMLElement>(null), { pathname } = useLocation(), shown = useRef(pathname), { compact } = usePrefs(), [over, show] = useState<'search' | 'keys'>()
  const [place, setPlace] = useState<HTMLElement | null>(null), [open, setOpen] = useState(false), [filled, setFilled] = useState(false), pane = useMemo(() => ({ place, open, setOpen, setFilled }), [place, open])

  // A new page is not a page load here, so move the focus there for keyboard and screen reader users.
  useEffect(() => {
    if (shown.current === pathname) return
    shown.current = pathname
    if (!main.current?.contains(document.activeElement)) main.current?.focus()
  }, [pathname])
  useKeys({ search: () => show('search'), keys: () => show('keys'), compact: () => setPrefs({ compact: !compact }), details: () => { if (filled) setOpen(!open) }, write: () => main.current?.querySelector<HTMLElement>('textarea')?.focus() })

  return (
    <PaneContext value={pane}>
      <div className={css.shell}>
        <a className={css.skip} href="#content" onClick={e => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
        <Sidebar compact={compact} onSearch={() => show('search')} />
        <div className={css.column}>
          <ConnectionBanner />
          <div className={css.stage}>
            <div className={css.view}>
              <header className={css.top}>
                <button type="button" className={`${css.tool} ${css.small}`} aria-label="Search" onClick={() => show('search')}><Icon name="search" /></button>
                <LinkButton to="/agents/new" aria-current={pathname === '/agents/new' ? 'page' : undefined}>New agent</LinkButton>
              </header>
              <main id="content" ref={main} tabIndex={-1} className={css.main}><Outlet /></main>
            </div>
            <div ref={setPlace} className={css.details} />
          </div>
        </div>
      </div>
      {over === 'search' && <Palette onClose={() => show(undefined)} />}
      {over === 'keys' && <Dialog title="Keyboard shortcuts" busy={false} onClose={() => show(undefined)}><Shortcuts /><div className={ui.actions}><Button onClick={() => show(undefined)}>Close</Button></div></Dialog>}
    </PaneContext>
  )
}

function useKeys(does: { search: () => void; keys: () => void; compact: () => void; details: () => void; write: () => void }) {
  const go = useNavigate(), { tiles, lines } = useRoster(), { pathname } = useLocation(), everyone = [...tiles, ...lines].map(e => e.agent ? draftAt(e.agent.id) : groupAt(e.group.id))
  const step = (by: number) => { const now = everyone.findIndex(to => pathname === to || pathname.startsWith(`${to}/`)); if (everyone.length) void go(everyone[now < 0 ? by > 0 ? 0 : everyone.length - 1 : (now + by + everyone.length) % everyone.length]!) }
  useShortcuts(e => {
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return () => step(e.key === 'ArrowDown' ? 1 : -1)
      const to = /^Digit([1-9])$/.exec(e.code)?.[1]
      return to && everyone[Number(to) - 1] ? () => void go(everyone[Number(to) - 1]!) : undefined
    }
    if (!e.ctrlKey && !e.metaKey || e.shiftKey) return undefined
    if (e.altKey) return e.code === 'KeyB' ? does.details : undefined
    return { k: does.search, '/': does.keys, b: does.compact, i: does.write, ',': () => void go('/settings') }[e.key.toLowerCase()]
  })
}

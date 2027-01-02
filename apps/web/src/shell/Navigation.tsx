import { use, useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useLocation } from 'react-router'
import { setPrefs, usePrefs, widthIn, WIDTHS } from '../parts/prefs.ts'
import { Roster } from '../parts/Roster.tsx'
import { Icon } from '../ui/Icon.tsx'
import { MenuButton } from '../ui/Menu.tsx'
import { PHONE, useMedia } from '../ui/useMedia.ts'
import { ConnectionLabel } from './Connection.tsx'
import { OverContext } from './over.ts'
import css from './Shell.module.css'

/** Everyone to talk to, and below them whose app this is. */
export function Sidebar() {
  const { width, ...prefs } = usePrefs(), phone = useMedia(PHONE), compact = prefs.compact && !phone, show = use(OverContext), { pathname } = useLocation()
  return (
    <div className={css.sidebar} data-compact={compact} data-here={pathname === '/' || undefined} style={compact ? undefined : { width }}>
      <div className={css.tools}>
        <button type="button" className={css.tool} aria-label="Search" title="Search" onClick={() => show('search')}><Icon name="search" size={18} /></button>
        <button type="button" className={css.tool} aria-label="New Bot" title="New Bot" onClick={() => show('bot')}><Icon name="plus" size={18} /></button>
      </div>
      <nav className={css.people} aria-label="Bots"><Roster compact={compact} /></nav>
      <div className={css.foot}>
        <Account />
        <button type="button" className={css.connect} aria-label="Connect apps" onClick={() => show('apps')}><span>Connect apps</span><Icon name="apps" size={20} /></button>
      </div>
      <ConnectionLabel />
      <Grip width={width} compact={compact} />
    </div>
  )
}

/** What belongs to the user and to no Bot. There are no accounts and no sign-in: whoever uses this computer is the user. */
function Account() {
  const show = use(OverContext)
  return (
    <MenuButton label="Menu" up shift={-3} gap={4} width={228} className={css.account} items={[
      { name: 'Settings', icon: 'gear', onChoose: () => show('settings') },
      { name: 'Connect apps', icon: 'apps', onChoose: () => show('apps') },
      { name: 'Routines', icon: 'calendar', onChoose: () => show('routines') },
      { name: 'Keyboard shortcuts', icon: 'keys', apart: true, onChoose: () => show('keys') },
      { name: 'About', icon: 'info', onChoose: () => show('about') },
    ]}><span className={css.initials} aria-hidden="true">Y</span><span className={css.word}>You</span></MenuButton>
  )
}

/** The edge of the sidebar. It can be pulled, and moved with the arrow keys. A small sidebar opens when it is pulled to the right. */
function Grip({ width, compact }: { width: number; compact: boolean }) {
  const from = useRef<{ x: number; width: number } | null>(null)
  useEffect(() => () => { document.body.style.cursor = '' }, [])
  const end = () => { from.current = null; document.body.style.cursor = '' }
  return (
    <div role="separator" tabIndex={0} aria-label="Width of the sidebar" aria-orientation="vertical" aria-valuenow={width} aria-valuemin={WIDTHS[0]} aria-valuemax={WIDTHS[1]} className={css.grip}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => { from.current = { x: e.clientX, width }; e.currentTarget.setPointerCapture(e.pointerId); document.body.style.cursor = 'col-resize' }}
      onPointerMove={e => { if (!from.current) return; const by = e.clientX - from.current.x; if (!compact) setPrefs({ width: widthIn(from.current.width + by) }); else if (by > 24) { end(); setPrefs({ compact: false }) } }} onPointerUp={end} onPointerCancel={end} onDoubleClick={() => setPrefs(compact ? { compact: false } : { width: 280 })}
      onKeyDown={(e: KeyboardEvent) => { const by = e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0; if (by) { e.preventDefault(); setPrefs(compact ? { compact: by < 0 } : { width: widthIn(width + by) }) } }} />
  )
}

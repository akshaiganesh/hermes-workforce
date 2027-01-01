import { use, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { useDevices, useRemoveDevice } from '../api/queries.ts'
import { initials } from '../parts/initials.ts'
import { later } from '../parts/later.tsx'
import { setPrefs, usePrefs, widthIn, WIDTHS } from '../parts/prefs.ts'
import { Roster } from '../parts/Roster.tsx'
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { MenuButton } from '../ui/Menu.tsx'
import { PHONE, useMedia } from '../ui/useMedia.ts'
import { ConnectionLabel, useConnectionWord } from './Connection.tsx'
import { OverContext } from './over.ts'
import css from './Shell.module.css'

/** Everyone to talk to, and below them whose app this is. */
export function Sidebar() {
  const { width, ...prefs } = usePrefs(), phone = useMedia(PHONE), compact = prefs.compact && !phone, show = use(OverContext), { pathname } = useLocation()
  return (
    <div className={css.sidebar} data-compact={compact} data-here={pathname === '/' || undefined} style={compact ? undefined : { width }}>
      <div className={css.tools}>
        <button type="button" className={css.tool} aria-label="Search" title="Search" onClick={() => show('search')}><Icon name="search" size={18} /></button>
        <Link to="/agents/new" className={css.tool} aria-label="New Bot" title="New Bot" aria-current={pathname === '/agents/new' ? 'page' : undefined}><Icon name="plus" size={18} /></Link>
      </div>
      <nav className={css.people} aria-label="Bots"><Roster compact={compact} /></nav>
      <div className={css.foot}>
        <Account />
        <button type="button" className={css.connect} aria-label="Connect apps" onClick={later('Connecting apps')}><span>Connect apps</span><Icon name="apps" size={20} /></button>
      </div>
      <ConnectionLabel />
      <Grip width={width} compact={compact} />
    </div>
  )
}

/** The app has no accounts: who is signed in is the device that was paired. */
function Account() {
  const devices = useDevices(), me = devices.data?.find(d => d.current), show = use(OverContext), remove = useRemoveDevice(), [leaving, leave] = useState(false), word = useConnectionWord(), close = () => { leave(false); remove.reset() }
  const name = me?.name ?? ''
  return (
    <>
      <MenuButton label="Account" up shift={-3} gap={4} width={228} className={css.account} items={[
        { name: 'Hermes', icon: 'gauge', end: word, onChoose: () => show('settings') },
        { name: 'Upgrade to Super', icon: 'upgrade', onChoose: later('Upgrading') },
        { name: 'Settings', icon: 'gear', apart: true, onChoose: () => show('settings') },
        { name: 'More', icon: 'more', more: [
          { name: 'Changelog', icon: 'notes', onChoose: later('The changelog') },
          { name: 'Help center', icon: 'help', apart: true, onChoose: later('The help center') },
          { name: 'Keyboard shortcuts', icon: 'keys', onChoose: () => show('keys') },
          { name: 'Send feedback', icon: 'chat', onChoose: later('Sending feedback') },
          { name: 'About', icon: 'info', onChoose: () => show('about') },
        ] },
        { name: 'Add account', icon: 'personPlus', apart: true, onChoose: later('Adding an account') },
        { name: 'Sign out', icon: 'leave', disabled: !me, onChoose: () => leave(true) },
      ]}><span className={css.initials} aria-hidden="true">{initials(name)}</span><span className={css.word}>{name}</span></MenuButton>
      {leaving && me && <ConfirmDialog title="Sign out?" action="Sign out" busy={remove.isPending} error={remove.error?.message} onClose={close} onConfirm={() => remove.mutate(me.id, { onSuccess: close })}>This browser needs a new pairing code to use the app again.</ConfirmDialog>}
    </>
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

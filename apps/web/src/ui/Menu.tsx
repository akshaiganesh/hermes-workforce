import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './Icon.tsx'
import css from './ui.module.css'

export interface MenuItem { name: string; icon?: IconName; /** In place of the icon. */ face?: ReactNode; /** Quiet words on the right. */ end?: string; danger?: boolean; disabled?: boolean; /** One of several, and is it this one? */ chosen?: boolean; /** A thin line above it. */ apart?: boolean; /** A second menu beside this one, in place of an action. */ more?: MenuItem[]; onChoose?: () => void }
/** Where a menu opens: under a button, or where the pointer was. `end`: x is its right side. */
export type Anchor = { x: number; y: number; up?: boolean; end?: boolean }
const EDGE = 12, LINE = 5

/** It is see-through, not hidden, until it has a place: a hidden element cannot take the focus. Arrow keys, Home, End and the first letter move; Enter chooses; Right and Left open and close a second menu. Escape, Tab and a click elsewhere close. The focus goes back to where it was. */
export function Menu({ label, items, at, width, roomy, onClose, onBack }: { label: string; items: MenuItem[]; at: Anchor; width?: number | undefined; /** More room between icon and words. */ roomy?: boolean | undefined; onClose: () => void; /** Only a second menu has it: back to the first one. */ onBack?: () => void }) {
  const box = useRef<HTMLDivElement>(null), [place, set] = useState<{ left: number; top: number }>(), [second, open] = useState<{ item: MenuItem; at: Anchor }>(), close = useRef(onClose)
  // Everything outside an open dialog is dead to the user, so a menu from inside one belongs into it.
  const [home] = useState(() => [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.body)
  close.current = onClose
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = box.current!, left = at.end ? at.x - w : at.x, top = at.up ? at.y - h : at.y
    set({ left: Math.max(EDGE, Math.min(left, innerWidth - w - EDGE)), top: Math.max(EDGE, Math.min(top, innerHeight - h - EDGE)) })
  }, [at])
  // Before the next drawing: a dialog that a line opens has to find the focus back on the button.
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null, inside = box.current!
    // Opened with the keyboard it starts on the first line; opened with the mouse nothing is chosen yet.
    ;(before?.matches(':focus-visible') ? inside.querySelector<HTMLElement>('[role^=menuitem]:not(:disabled)') : inside)?.focus()
    const away = (e: Event) => { if (!(e.target as Element).closest?.('[role=menu]')) close.current() }, gone = () => close.current()
    if (!onBack) { document.addEventListener('pointerdown', away, true); window.addEventListener('resize', gone); window.addEventListener('blur', gone) }
    return () => {
      document.removeEventListener('pointerdown', away, true); window.removeEventListener('resize', gone); window.removeEventListener('blur', gone)
      const now = document.activeElement
      if (now === document.body || (onBack ? inside.contains(now) : now?.closest('[role=menu]'))) before?.focus()
    }
  }, [])
  const beside = (item: MenuItem, el: HTMLElement) => { const r = box.current!.getBoundingClientRect(); open({ item, at: { x: r.right + 4, y: el.getBoundingClientRect().top - LINE } }) }
  const move = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); return onClose() }
    if (e.key === 'ArrowLeft' && onBack) { e.preventDefault(); e.stopPropagation(); return onBack() }
    const all = [...box.current!.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)')], now = all.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowRight' && all[now]?.ariaHasPopup) { e.preventDefault(); return all[now].click() }
    const to = e.key === 'ArrowDown' ? now + 1 : e.key === 'ArrowUp' ? Math.max(now, 0) - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1
      : /^\S$/.test(e.key) ? all.findIndex(i => i.textContent?.toLowerCase().startsWith(e.key.toLowerCase())) : null
    if (to === null || !all.length || to < 0 && e.key !== 'ArrowUp') return
    e.preventDefault(); all.at(to % all.length)?.focus()
  }
  return createPortal(
    <>
      <div ref={box} role="menu" tabIndex={-1} aria-label={label} className={css.menu} data-roomy={roomy || undefined} style={{ width, ...(place ?? { opacity: 0, left: 0, top: 0 }) }} onKeyDown={move} onContextMenu={e => e.preventDefault()}>
        {items.map(i => (
          <button key={i.name} type="button" role={i.chosen === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={i.chosen} tabIndex={-1} disabled={i.disabled} data-danger={i.danger || undefined} data-apart={i.apart || undefined}
            aria-haspopup={i.more ? 'menu' : undefined} aria-expanded={i.more ? second?.item === i : undefined}
            onPointerMove={e => { if (second?.item === i) return; if (document.activeElement !== e.currentTarget) e.currentTarget.focus(); if (i.more) beside(i, e.currentTarget); else if (second) open(undefined) }}
            onClick={e => { if (i.more) return beside(i, e.currentTarget); onClose(); i.onChoose?.() }}>
            {i.face ? <i>{i.face}</i> : i.icon && <Icon name={i.icon} />}<span>{i.name}</span>{i.end && <small>{i.end}</small>}{i.more && <Icon name="next" />}{i.chosen && <Icon name="check" />}
          </button>
        ))}
      </div>
      {second && <Menu key={second.item.name} label={second.item.name} items={second.item.more!} at={second.at} width={180} onClose={onClose} onBack={() => open(undefined)} />}
    </>, home)
}

interface ButtonProps { label: string; items: MenuItem[]; /** Opens above it. */ up?: boolean; /** Lines up with its right side. */ end?: boolean; gap?: number; /** Moves it sideways. */ shift?: number; width?: number; roomy?: boolean; className?: string | undefined; icon?: IconName; /** In place of the icon; the label stays its name. */ children?: ReactNode }
/** A button that opens a menu. */
export function MenuButton({ label, icon, items, up, end, gap = 4, shift = 0, width, roomy, className, children }: ButtonProps) {
  const button = useRef<HTMLButtonElement>(null), [at, open] = useState<Anchor>()
  const place = (): Anchor => { const r = button.current!.getBoundingClientRect(); return { x: (end ? r.right : r.left) + shift, y: up ? r.top - gap : r.bottom + gap, ...(up && { up }), ...(end && { end }) } }
  return (
    <>
      <button ref={button} type="button" className={className} aria-label={label} title={children ? undefined : label} aria-haspopup="menu" aria-expanded={!!at} onPointerDown={e => { if (at) { e.preventDefault(); e.nativeEvent.stopImmediatePropagation() } }}
        onClick={() => open(at ? undefined : place())}>{children ?? <Icon name={icon!} />}</button>
      {at && <Menu label={label} items={items} at={at} width={width} roomy={roomy} onClose={() => open(undefined)} />}
    </>
  )
}

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './Icon.tsx'
import css from './ui.module.css'

export interface MenuItem { name: string; icon?: IconName; keys?: string; danger?: boolean; disabled?: boolean; /** A thin line above it. */ apart?: boolean; onChoose: () => void }
/** Where a menu opens: under a button, or where the pointer was. */
export type Anchor = { x: number; y: number; up?: boolean }

/** It is see-through, not hidden, until it has a place: a hidden element cannot take the focus. Arrow keys, Home, End and the first letter move; Enter chooses; Escape, Tab and a click elsewhere close. The focus goes back to where it was. */
export function Menu({ label, items, at, onClose }: { label: string; items: MenuItem[]; at: Anchor; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), [place, set] = useState<{ left: number; top: number }>(), close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = box.current!, top = at.up ? at.y - h : at.y
    set({ left: Math.max(8, Math.min(at.x, innerWidth - w - 8)), top: Math.max(8, Math.min(top, innerHeight - h - 8)) })
  }, [at])
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, inside = box.current!
    inside.querySelector<HTMLElement>('[role=menuitem]:not(:disabled)')?.focus()
    const away = (e: Event) => { if (!inside.contains(e.target as Node)) close.current() }, gone = () => close.current()
    document.addEventListener('pointerdown', away, true); window.addEventListener('resize', gone); window.addEventListener('blur', gone)
    return () => {
      document.removeEventListener('pointerdown', away, true); window.removeEventListener('resize', gone); window.removeEventListener('blur', gone)
      if (inside.contains(document.activeElement) || document.activeElement === document.body) before?.focus()
    }
  }, [])
  const move = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); return onClose() }
    const all = [...box.current!.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)')], now = all.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowDown' ? now + 1 : e.key === 'ArrowUp' ? now - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1
      : /^\S$/.test(e.key) ? all.findIndex(i => i.textContent?.toLowerCase().startsWith(e.key.toLowerCase())) : null
    if (to === null || !all.length) return
    e.preventDefault(); all.at(to % all.length)?.focus()
  }
  return createPortal(
    <div ref={box} role="menu" aria-label={label} className={css.menu} style={place ?? { opacity: 0, left: 0, top: 0 }} onKeyDown={move} onContextMenu={e => e.preventDefault()}>
      {items.map(i => (
        <button key={i.name} type="button" role="menuitem" tabIndex={-1} disabled={i.disabled} data-danger={i.danger || undefined} data-apart={i.apart || undefined} onPointerMove={e => e.currentTarget.focus()} onClick={() => { onClose(); i.onChoose() }}>
          {i.icon && <Icon name={i.icon} />}<span>{i.name}</span>{i.keys && <kbd>{i.keys}</kbd>}
        </button>
      ))}
    </div>, document.body)
}

/** A round button that opens a menu. */
export function MenuButton({ label, icon, items, up, className }: { label: string; icon: IconName; items: MenuItem[]; up?: boolean; className?: string | undefined }) {
  const button = useRef<HTMLButtonElement>(null), [at, open] = useState<Anchor>()
  return (
    <>
      <button ref={button} type="button" className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={!!at} onPointerDown={e => { if (at) { e.preventDefault(); e.nativeEvent.stopImmediatePropagation() } }}
        onClick={() => { const r = button.current!.getBoundingClientRect(); open(at ? undefined : up ? { x: r.left, y: r.top - 8, up } : { x: r.left, y: r.bottom + 6 }) }}><Icon name={icon} /></button>
      {at && <Menu label={label} items={items} at={at} onClose={() => open(undefined)} />}
    </>
  )
}

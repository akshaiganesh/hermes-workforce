import { useEffect, useId, useRef, type ReactNode } from 'react'
import css from './ui.module.css'

/** Rendered only while open. The browser's own dialog keeps the focus inside, closes on Escape and gives the focus back. */
export function Dialog({ title, busy, onClose, wide, children }: { title: string; busy: boolean; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { const d = dialog.current!; d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={dialog} className={`${css.dialog} ${wide ? css.wideDialog : ''}`} aria-labelledby={id} onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  )
}

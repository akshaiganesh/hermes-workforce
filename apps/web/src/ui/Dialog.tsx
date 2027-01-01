import { useId, type ReactNode } from 'react'
import { useModal } from './useModal.ts'
import css from './ui.module.css'

/** Rendered only while open. The browser's own dialog keeps the focus inside, closes on Escape and gives the focus back. */
export function Dialog({ title, busy, onClose, wide, children }: { title: string; busy: boolean; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const dialog = useModal(), id = useId()
  return (
    <dialog ref={dialog} className={`${css.dialog} ${wide ? css.wideDialog : ''}`} aria-labelledby={id} onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  )
}

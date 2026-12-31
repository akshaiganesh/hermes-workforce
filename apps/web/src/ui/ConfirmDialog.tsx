import { useEffect, useRef, type ReactNode } from 'react'
import { Button } from './Button.tsx'
import { Notice } from './Notice.tsx'
import css from './ui.module.css'

interface Props { title: string; children: ReactNode; action: string; busy: boolean; error?: string; onConfirm: () => void; onClose: () => void }

/** Rendered only while open. The browser's own dialog keeps the focus inside, closes on Escape and gives the focus back. */
export function ConfirmDialog({ title, children, action, busy, error, onConfirm, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = dialog.current!; d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={dialog} className={css.dialog} aria-labelledby="dialog-title" onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
      <h2 id="dialog-title">{title}</h2>
      <p>{children}</p>
      {error && <Notice kind="error">{error}</Notice>}
      <div className={css.actions}>
        <Button onClick={onClose} disabled={busy} autoFocus>Cancel</Button>
        <Button kind="danger" onClick={onConfirm} disabled={busy}>{action}</Button>
      </div>
    </dialog>
  )
}

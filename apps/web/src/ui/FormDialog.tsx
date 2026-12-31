import type { ReactNode } from 'react'
import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'
import { errorText } from './Empty.tsx'
import { Notice } from './Notice.tsx'
import css from './ui.module.css'

interface Props { title: string; children: ReactNode; action: string; busy: boolean; disabled?: boolean; error?: unknown; onSubmit: () => void; onClose: () => void }

/** A few fields and one action. What was typed stays when the action fails. */
export const FormDialog = ({ title, children, action, busy, disabled, error, onSubmit, onClose }: Props) => (
  <Dialog title={title} busy={busy} onClose={onClose} wide>
    <form onSubmit={e => { e.preventDefault(); if (!busy && !disabled) onSubmit() }}>
      {children}
      {error ? <Notice kind="error">{errorText(error)}</Notice> : null}
      <div className={css.actions}>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind="primary" type="submit" disabled={busy || disabled}>{action}</Button>
      </div>
    </form>
  </Dialog>
)

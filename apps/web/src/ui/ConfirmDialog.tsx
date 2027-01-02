import type { ReactNode } from 'react'
import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'
import { Notice } from './Notice.tsx'
import css from './ui.module.css'

interface Props { title: string; children: ReactNode; action: string; /** Nothing is lost by it. */ calm?: boolean; busy: boolean; error?: string | undefined; onConfirm: () => void; onClose: () => void }

export const ConfirmDialog = ({ title, children, action, calm, busy, error, onConfirm, onClose }: Props) => (
  <Dialog title={title} busy={busy} onClose={onClose}>
    <p>{children}</p>
    {error && <Notice kind="error">{error}</Notice>}
    <div className={css.actions}>
      <Button onClick={onClose} disabled={busy} autoFocus>Cancel</Button>
      <Button kind={calm ? 'primary' : 'danger'} onClick={onConfirm} disabled={busy}>{action}</Button>
    </div>
  </Dialog>
)

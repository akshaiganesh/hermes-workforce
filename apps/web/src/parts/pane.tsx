/** The column on the right, for details of the chat that is open. The frame around the pages owns its place; a page fills it. */
import { createContext, use, useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../ui/Icon.tsx'
import css from './parts.module.css'

export interface PaneState { place: HTMLElement | null; open: boolean; setOpen: (open: boolean) => void; /** Is there a page with details now? */ setFilled: (filled: boolean) => void }
export const PaneContext = createContext<PaneState>({ place: null, open: false, setOpen() {}, setFilled() {} })

export function Pane({ label, children }: { label: string; children: ReactNode }) {
  const { place, open, setOpen, setFilled } = use(PaneContext)
  useEffect(() => { setFilled(true); return () => setFilled(false) }, [setFilled])
  if (!place || !open) return null
  return createPortal(
    <aside className={css.pane} aria-label={label} onKeyDown={e => { if (e.key === 'Escape' && !(e.target as Element).closest('dialog')) setOpen(false) }}>
      <div className={css.paneTop}><button type="button" className={css.bare} aria-label="Close details" title="Close details" onClick={() => setOpen(false)}><Icon name="close" /></button></div>
      <div className={css.paneBody}>{children}</div>
    </aside>, place)
}

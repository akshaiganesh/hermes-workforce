/** The column on the right, for details of the chat that is open. The frame around the pages owns its place; a page fills it. */
import { createContext, use, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../ui/Icon.tsx'
import { MenuButton, type MenuItem } from '../ui/Menu.tsx'
import { NARROW, useMedia } from '../ui/useMedia.ts'
import css from './Details.module.css'

export interface PaneState { place: HTMLElement | null; open: boolean; setOpen: (open: boolean) => void; /** Is there a page with details now? */ setFilled: (filled: boolean) => void }
export const PaneContext = createContext<PaneState>({ place: null, open: false, setOpen() {}, setFilled() {} })

interface Props { label: string; /** What the button with the gear does, or offers. */ manage: (() => void) | MenuItem[]; children: ReactNode }
export function Pane(props: Props) {
  const { place, open, setFilled } = use(PaneContext)
  useEffect(() => { setFilled(true); return () => setFilled(false) }, [setFilled])
  return place && open ? createPortal(<Opened {...props} />, place) : null
}

/** The button that opens it. The focus returns there. */
export const OPENER = 'details-opener'
function Opened({ label, manage, children }: Props) {
  const { setOpen } = use(PaneContext), pane = useRef<HTMLElement>(null), over = useMedia(NARROW)
  // Where it covers the chat, the keyboard has to be inside it as well.
  useLayoutEffect(() => { if (over && !pane.current!.contains(document.activeElement)) pane.current!.focus() }, [over])
  useLayoutEffect(() => () => { if (pane.current!.contains(document.activeElement)) setTimeout(() => { if (document.activeElement === document.body) document.getElementById(OPENER)?.focus() }) }, [])
  return (
    <aside ref={pane} tabIndex={-1} className={css.pane} aria-label={label} onKeyDown={e => { if (e.key === 'Escape' && !(e.target as Element).closest('dialog')) setOpen(false) }}>
      <div className={css.top}>
        {Array.isArray(manage) ? <MenuButton label="Manage" className={css.round} items={manage}><Icon name="gear" size={18} /></MenuButton> : <button type="button" className={css.round} aria-label="Manage" title="Manage" onClick={manage}><Icon name="gear" size={18} /></button>}
        <button type="button" className={css.round} aria-label="Close" title="Close" onClick={() => setOpen(false)}><Icon name="close" size={18} /></button>
      </div>
      <div className={css.body}>{children}</div>
    </aside>
  )
}

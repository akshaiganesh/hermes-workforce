/** What a chat with one agent and a group have in common: the name on top, the messages, the place to write, and the details on the right. */
import { use, type ReactNode } from 'react'
import { OPENER, PaneContext } from './pane.tsx'
import css from './parts.module.css'

export function ChatFrame({ name, face, children, dock }: { /** Who it is with. It names the page and the browser tab: words of an agent never do. */ name: string; face: ReactNode; children: ReactNode; dock: ReactNode }) {
  const { open, setOpen } = use(PaneContext)
  return (
    <div className={css.chat}>
      <title>{name}</title>
      <div className={css.bar}>
        <div className={css.pill} data-face>
          {face}<h1>{name}</h1>
          <button type="button" id={OPENER} aria-label="View conversation details" title="View conversation details" aria-expanded={open} onClick={() => setOpen(!open)} />
        </div>
      </div>
      <div className={css.transcript}>{children}</div>
      <div className={css.dock}>{dock}</div>
    </div>
  )
}

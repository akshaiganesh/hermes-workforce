/** What a chat with one agent and a group have in common: the name on top, the messages, the place to write, and the details on the right. */
import { use, type ReactNode } from 'react'
import { PaneContext } from './pane.tsx'
import css from './parts.module.css'

interface Props { /** Names the page. */ title: string; /** Names the browser tab instead, where the title may be words of an agent. */ tab?: string; /** Who it is with, before the title. */ who?: string; face: ReactNode; /** Opens the details. */ details: string; children: ReactNode; dock: ReactNode }

export function ChatFrame({ title, tab, who, face, details, children, dock }: Props) {
  const { open, setOpen } = use(PaneContext)
  return (
    <div className={css.chat}>
      <title>{`${tab ?? title} – Workforce`}</title>
      <div className={css.bar}>
        <div className={css.pill}>
          {face}{who && <span className={css.who}>{who}</span>}<h1>{title}</h1>
          <button type="button" aria-label={details} title={details} aria-expanded={open} onClick={() => setOpen(!open)} />
        </div>
      </div>
      <div className={css.transcript}>{children}</div>
      <div className={css.dock}>{dock}</div>
    </div>
  )
}

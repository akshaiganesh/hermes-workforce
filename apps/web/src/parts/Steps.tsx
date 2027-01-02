/** What an agent did for an answer: one quiet line. Opened it lists the steps, and a second time what exactly was used. */
import { useState } from 'react'
import type { ToolCall } from '@workforce/protocol'
import { Icon } from '../ui/Icon.tsx'
import { doingOf, summaryOf } from './activity.ts'
import css from './Steps.module.css'

export function StepsLine({ tools, ended = {} }: { tools: ToolCall[]; ended?: Record<string, { ok: boolean; result: string }> }) {
  const [open, setOpen] = useState(false), [exact, setExact] = useState(false)
  return (
    <div className={css.steps}>
      <button type="button" className={css.line} aria-expanded={open} onClick={() => setOpen(!open)}><span>{summaryOf(tools)}</span><Icon name="next" size={12} /></button>
      {open && (
        <div className={css.open}>
          <ol>{tools.map((t, i) => { const d = doingOf(t), end = ended[t.id]; return <li key={t.id || i}><Icon name={d.icon} size={14} /><div><span>{d.done}</span>{exact && <pre>{[t.name, JSON.stringify(t.args, null, 1), end?.result].filter(v => v && v !== '{}').join('\n')}</pre>}</div></li> })}</ol>
          <button type="button" className={css.more} onClick={() => setExact(!exact)}>{exact ? 'Hide technical details' : 'Technical details'}</button>
        </div>
      )}
    </div>
  )
}

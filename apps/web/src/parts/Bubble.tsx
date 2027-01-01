/** One thing that was said, in the shape every chat uses. */
import type { ReactNode } from 'react'
import { formatClock, formatMoment } from '../ui/Time.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Avatar, type Mood } from './Avatar.tsx'
import { useReadAloud } from './voice.ts'
import ui from '../ui/ui.module.css'
import css from './parts.module.css'

export interface Line { side: 'user' | 'agent' | 'other'; who: string | null; at: number | null }
/** Where a message stands in a run of messages from the same one. */
export function runOf(now: Line, before: Line | undefined, after: Line | undefined) {
  const same = (a: Line | undefined) => !!a && a.side === now.side && a.who === now.who
  return { first: !same(before), last: !same(after) }
}
const QUIET_MS = 3_600_000
/** A time is shown at the start and after a long silence, not at every message. */
export const needsMoment = (at: number | null, before: number | null | undefined) => at !== null && (before === undefined || before === null || at - before > QUIET_MS || new Date(at).toDateString() !== new Date(before).toDateString())
export const Moment = ({ at }: { at: number }) => <time className={css.moment} dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{formatMoment(at)}</time>

/** The name and the time are read aloud for every message; the side and the colour show them to everyone else. */
export const Bubble = ({ side, name, at, shown, aloud, children }: { side: 'user' | 'agent'; name: string; at?: number | null; /** The name is also visible, where several agents talk. */ shown?: ReactNode; /** What can be read aloud. */ aloud?: string | undefined; children: ReactNode }) => (
  <>
    {shown}
    <div className={css.said} data-side={side}>
      <div className={css.bubble} data-side={side}><span className="unseen">{name}{at ? `, ${formatMoment(at)}` : ''}: </span>{children}</div>
      {aloud && <ReadAloud text={aloud} />}
      {at ? <time aria-hidden="true" dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{formatClock(at)}</time> : null}
    </div>
  </>
)
function ReadAloud({ text }: { text: string }) {
  const { state, problem, press } = useReadAloud(text), words = problem || (state === 'off' ? 'Read aloud' : 'Stop reading')
  return <button type="button" className={css.aloud} data-state={problem ? 'problem' : state} aria-label={words} title={words} onClick={press}><Icon name={state === 'off' ? 'wave' : 'stop'} size={14} /></button>
}
/** The agent itself shows what it does: three dots while it thinks, its face while it writes or works. */
export const Thinking = ({ id, mood = 'thinking', children }: { id: string; mood?: Mood; children: ReactNode }) => <p className={css.thinking} role="status"><Avatar id={id} size={40} mood={mood} /><span className={ui.shimmer}>{children}</span></p>

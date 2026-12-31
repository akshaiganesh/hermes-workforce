import { useLive } from '../live/LiveProvider.tsx'
import type { LiveState } from '../live/connection.ts'
import { Button } from '../ui/Button.tsx'
import css from './Shell.module.css'

function describe({ link, hermes }: LiveState): { label: string; good: boolean; problem?: string } {
  if (link === 'connecting') return { label: 'Connecting', good: false }
  if (link !== 'open') return { label: 'Reconnecting', good: false, problem: 'Lost the connection to the backend. Trying again.' }
  if (hermes === 'disconnected') return { label: 'Hermes offline', good: false, problem: 'Hermes is offline. The backend is reconnecting.' }
  return { label: 'Connected', good: true }
}

export function ConnectionLabel() {
  const { label, good } = describe(useLive())
  return <p className={css.connection} data-good={good} data-testid="connection">{label}</p>
}

/** Nothing while all is well. The empty region stays, so that screen readers announce what appears in it. */
export function ConnectionBanner() {
  const live = useLive(), { problem } = describe(live)
  return (
    <div role="status">
      {problem && <div className={css.banner}><span>{problem}</span>{live.link === 'waiting' && <Button onClick={live.retryNow}>Retry now</Button>}</div>}
    </div>
  )
}

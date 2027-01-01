import { useLive } from '../live/LiveProvider.tsx'
import type { LiveState } from '../live/connection.ts'
import { useSecurity } from '../api/queries.ts'
import { describeSecurity, StopWorkforce } from '../parts/Workforce.tsx'
import { Button } from '../ui/Button.tsx'
import css from './Shell.module.css'

function describe({ link, hermes }: LiveState): { label: string; good: boolean; problem?: string } {
  if (link === 'connecting') return { label: 'Connecting', good: false }
  if (link !== 'open') return { label: 'Reconnecting', good: false, problem: 'Lost the connection to the backend. Trying again.' }
  if (hermes === 'disconnected') return { label: 'Hermes offline', good: false, problem: 'Hermes is offline. The backend is reconnecting.' }
  return { label: 'Connected', good: true }
}

export const useConnectionWord = () => describe(useLive()).label
/** Only read aloud and by tests: the banner shows every problem. */
export const ConnectionLabel = () => <p className="unseen" data-testid="connection">{useConnectionWord()}</p>

/** Nothing while all is well. The empty region stays, so that screen readers announce what appears in it. */
export function ConnectionBanner() {
  const live = useLive(), { problem } = describe(live), { data: security } = useSecurity()
  // Without a workforce there is nothing to stop, and the pages that need one say so themselves.
  const blocked = security && security.installed && !security.healthy ? describeSecurity(security) : null
  return (
    <div role="status">
      {problem && <div className={css.banner}><span>{problem}</span>{live.link === 'waiting' && <Button onClick={live.retryNow}>Retry now</Button>}</div>}
      {!problem && blocked && <div className={css.banner}><span><strong>{blocked.name}.</strong> {blocked.why}</span>{security?.stoppedAt != null && <StopWorkforce />}</div>}
    </div>
  )
}

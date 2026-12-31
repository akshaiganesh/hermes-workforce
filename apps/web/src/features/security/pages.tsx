import { Link, useSearchParams } from 'react-router'
import type { AuditItem } from '@workforce/protocol'
import { useAgentName, useAudit, useSecurity } from '../../api/queries.ts'
import { placeOf } from '../../parts/places.ts'
import { describeSecurity, SecurityBadge, StopWorkforce } from '../../parts/Workforce.tsx'
import { Badge } from '../../ui/Badge.tsx'
import { Failed } from '../../ui/Empty.tsx'
import { Select } from '../../ui/Field.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Facts, Page, Row, Rows, Section } from '../../ui/Page.tsx'
import { Pages } from '../../ui/Pages.tsx'
import { Time } from '../../ui/Time.tsx'

export function SecurityPage() {
  const security = useSecurity(), s = security.data
  return (
    <Page title="Security" actions={<StopWorkforce />}>
      {!s ? security.error ? <Failed error={security.error} onRetry={() => void security.refetch()} /> : <Loading /> : (
        <>
          <Facts facts={[['State', <SecurityBadge state={s} />], ['Last check', s.checkedAt === null ? 'Never' : <Time at={s.checkedAt} />], ['Stopped', s.stoppedAt !== null && <Time at={s.stoppedAt} />]]} />
          <p>{describeSecurity(s).why}</p>
          {s.installed && s.problems.length > 0 && <Rows label="Problems">{s.problems.map(p => <li key={`${p.code}${p.agentId}`}>{p.message}</li>)}</Rows>}
          <details><summary>What this does and does not protect</summary>
            <p>The guard checks each tool call of the workforce inside Hermes and refuses what an agent may not do. This app withdraws its permission within about 20 seconds when the guard cannot be verified.</p>
            <p>It limits what a fooled agent can do. It does not isolate Hermes from your computer: Main Hermes in Telegram or the terminal runs as your user, and hidden text on websites can still distort results.</p>
          </details>
        </>
      )}
      <Section title="What the guard decided"><Audit /></Section>
    </Page>
  )
}

const KINDS: Record<AuditItem['decision'], { name: string; kind: 'good' | 'bad' | 'attention' | 'neutral' }> = {
  allow: { name: 'Allowed', kind: 'neutral' }, block: { name: 'Refused', kind: 'bad' }, approve: { name: 'Asked you', kind: 'attention' }, incident: { name: 'Alert', kind: 'bad' },
}
function Audit() {
  const [params, set] = useSearchParams(), decision = params.get('show') ?? 'block', taskId = params.get('task') ?? undefined, name = useAgentName()
  const audit = useAudit({ taskId, ...(decision !== 'all' && { decision }) })
  return (
    <>
      <Select label="Show" value={decision} onChange={e => set(old => { old.set('show', e.target.value); return old }, { replace: true })} options={[{ value: 'block', name: 'Refused' }, { value: 'incident', name: 'Alerts' }, { value: 'approve', name: 'Asked you' }, { value: 'allow', name: 'Allowed' }, { value: 'all', name: 'Everything' }]} />
      {taskId && <p>Only one task. <Link to={`/security?show=${decision}`}>Show all</Link></p>}
      <Pages list={audit} items={p => p.items} empty={<p className="quiet">Nothing here.</p>} more="Show older">
        {all => (
          <Rows label="Guard decisions">
            {all.map(i => {
              const place = placeOf({ ...i, groupId: null })
              return <li key={i.id}><Row><Badge kind={KINDS[i.decision].kind}>{KINDS[i.decision].name}</Badge>{i.agentId && <strong>{name(i.agentId)}</strong>}{i.tool && <code>{i.tool}</code>}<span className="quiet"><Time at={i.at} /></span>{place && <Link to={place.to}>{place.name}</Link>}</Row>{i.reason && <p>{i.reason}</p>}</li>
            })}
          </Rows>
        )}
      </Pages>
    </>
  )
}

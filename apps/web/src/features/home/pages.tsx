import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useActivity, useAgents, useSecurity, useTasks, useWaiting } from '../../api/queries.ts'
import { AgentBadge } from '../../parts/Badges.tsx'
import { columnOf, type Column } from '../../parts/board.ts'
import { Avatar, moodOf } from '../../parts/Avatar.tsx'
import { agentAt, placeOf, taskAt } from '../../parts/places.ts'
import { StartChat } from '../../parts/StartChat.tsx'
import { Timeline } from '../../parts/Timeline.tsx'
import { SecurityBadge, StopWorkforce, WorkforceNotice } from '../../parts/Workforce.tsx'
import { Failed } from '../../ui/Empty.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Page, Row, Rows, Section } from '../../ui/Page.tsx'
import parts from '../../parts/parts.module.css'
import css from './Home.module.css'

const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Each number leads to a list with exactly that many entries: both come from the same data. */
export function HomePage() {
  const waiting = useWaiting(), tasks = useTasks(), agents = useAgents(), security = useSecurity(), recent = useActivity({}, 10), alerts = useActivity({ type: 'security' }, 5)
  const inColumn = (c: Column) => (tasks.data ?? []).filter(t => columnOf(t) === c), stuck = inColumn('needs_you'), failed = inColumn('failed'), busy = agents.data?.filter(a => a.status === 'busy') ?? []
  const main = agents.data?.find(a => a.isDefault)
  const todo = [
    waiting.approvals > 0 && <Link to="/approvals">{some(waiting.approvals, 'approval waits', 'approvals wait')}</Link>, stuck.length > 0 && <Link to="/tasks?show=needs_you">{some(stuck.length, 'task needs you', 'tasks need you')}</Link>,
    waiting.memories.length > 0 && <Link to="/memory">{some(waiting.memories.length, 'memory to review', 'memories to review')}</Link>,
  ].filter(Boolean) as ReactNode[]
  return (
    <div className={css.home}>
    <Page title="Home" actions={<StopWorkforce />}>
      <WorkforceNotice />
      <Section title="Needs you">
        {waiting.error ? <Failed error={waiting.error} /> : waiting.isPending ? <Loading /> : todo.length ? <Rows label="Needs you">{todo.map((t, i) => <li key={i}>{t}</li>)}</Rows> : <p className="quiet">Nothing waits for you.</p>}
      </Section>
      <Section title="Running now">
        {busy.length ? <Rows label="Running now">{busy.map(a => { const place = a.activity && placeOf({ agentId: a.id, ...a.activity }); return <li key={a.id} className={css.agent}><Avatar id={a.id} size={28} mood="working" /><span><strong className="named">{a.name}</strong>: {place ? <Link to={place.to}>{a.statusReason}</Link> : a.statusReason}</span></li> })}</Rows> : <p className="quiet">No agent is working.</p>}
      </Section>
      {failed.length > 0 && <Section title="Failed" actions={<Link to="/tasks?show=failed">{some(failed.length, 'failed task', 'failed tasks')}</Link>}><Rows label="Failed">{failed.slice(0, 5).map(t => <li key={t.id}><Link to={taskAt(t.id)}>{t.title}</Link>{t.blockReason && <p className="quiet">{t.blockReason}</p>}</li>)}</Rows></Section>}
      <Section title="Security" actions={<Link to="/security">Open</Link>}>
        {security.data ? <SecurityBadge state={security.data} /> : <Loading />}
        {alerts.data?.pages[0]?.items.length ? <Timeline items={alerts.data.pages[0].items} /> : null}
      </Section>
      <Section title="Agents" actions={<Link to="/agents">All agents</Link>}>
        {agents.data ? <Rows label="Agents">{agents.data.map(a => <li key={a.id} className={css.agent}><Avatar id={a.id} size={28} mood={moodOf(a.status)} /><Row><Link className="named" to={agentAt(a.id)}>{a.name}</Link><AgentBadge status={a.status} /></Row></li>)}</Rows> : agents.error ? <Failed error={agents.error} onRetry={() => void agents.refetch()} /> : <Loading />}
      </Section>
      <Section title="Recent activity" actions={<Link to="/activity">All activity</Link>}>
        {recent.data?.pages[0]?.items.length ? <Timeline items={recent.data.pages[0].items} /> : <p className="quiet">Nothing yet. <Link to="/chats">Start a chat</Link> or give Main Hermes a <Link to="/goals">goal</Link>.</p>}
      </Section>
    </Page>
    {main?.enabled && <div className={`${parts.dock} ${css.dock}`}><StartChat agentId={main.id} /></div>}
    </div>
  )
}

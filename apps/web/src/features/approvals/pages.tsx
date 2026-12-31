import { useDecisionHistory, useGoal, useTasks, useWaiting } from '../../api/queries.ts'
import { DecisionCard, DecisionRecord } from '../../parts/Decision.tsx'
import { PlanCard } from '../../parts/Plan.tsx'
import { goalAt } from '../../parts/places.ts'
import { Link } from 'react-router'
import { Empty, Failed } from '../../ui/Empty.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Page, Rows, Section } from '../../ui/Page.tsx'
import { Pages } from '../../ui/Pages.tsx'

export function ApprovalsPage() {
  const waiting = useWaiting(), history = useDecisionHistory()
  return (
    <Page title="Approvals">
      <Section title={waiting.approvals ? `Waiting for you (${waiting.approvals})` : 'Waiting for you'}>
        {waiting.error ? <Failed error={waiting.error} /> : waiting.isPending ? <Loading /> : waiting.approvals === 0 && <Empty title="Nothing waits for you">Requests from agents and new plans appear here.</Empty>}
        {waiting.decisions.map(d => <DecisionCard key={d.id} decision={d} />)}
        {waiting.plans.map(id => <WaitingPlan key={id} id={id} />)}
      </Section>
      <Section title="History">
        <p className="quiet">Kept for 90 days.</p>
        <Pages list={history} items={p => p.decisions} empty={<p className="quiet">Nothing has been decided yet.</p>} more="Show older">{all => <Rows label="History">{all.map(d => <DecisionRecord key={d.id} decision={d} />)}</Rows>}</Pages>
      </Section>
    </Page>
  )
}

function WaitingPlan({ id }: { id: string }) {
  const goal = useGoal(id), tasks = useTasks()
  if (goal.error) return <Failed error={goal.error} onRetry={() => void goal.refetch()} />
  if (!goal.data) return tasks.data ? <Loading /> : null
  return goal.data.plan && <><p><Link to={goalAt(id)}>{goal.data.goal || 'Goal'}</Link></p><PlanCard goal={goal.data} plan={goal.data.plan} /></>
}

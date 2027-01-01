/** The plan of a goal: the exact task texts, approved once and together. */
import type { ReactNode } from 'react'
import type { Goal, Plan } from '@workforce/protocol'
import { api } from '../api/client.ts'
import { keys, useAction, useAgentName } from '../api/queries.ts'
import { Button } from '../ui/Button.tsx'
import { errorText } from '../ui/Empty.tsx'
import { Exact } from '../ui/Exact.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Card, Row } from '../ui/Page.tsx'
import css from './parts.module.css'

export function PlanCard({ goal, plan, children }: { goal: Goal; plan: Plan; /** What it is for, where that is not plain. */ children?: ReactNode }) {
  const name = useAgentName(), title = (id: string) => plan.tasks.find(t => t.id === id)?.title ?? 'an earlier task'
  // The fingerprint stands for exactly the texts below. If they change before the click, the backend refuses and the new ones appear.
  const approve = useAction((digest: string) => api.approvePlan(goal.id, digest), keys.goals, keys.tasks)
  const refuse = useAction(async (ids: string[]) => { for (const id of ids) await api.archiveTask(id) }, keys.goals, keys.tasks), error = approve.error ?? refuse.error, busy = approve.isPending || refuse.isPending
  return (
    <Card label="Plan waiting for your approval">
      <p className={css.label}>Needs your OK</p>
      <h2>{plan.tasks.length === 1 ? 'Main Hermes planned 1 task' : `Main Hermes planned ${plan.tasks.length} tasks`}</h2>
      {children}
      <p>Nothing starts before you approve. Read the texts: specialists see exactly this, and the scout may use words from it in web searches.</p>
      <ol>
        {plan.tasks.map(t => (
          <li key={t.id}>
            <strong>{t.title}</strong> <span className="quiet">for {name(t.assigneeId)}{t.parentIds.length > 0 && `, after ${t.parentIds.map(title).join(', ')}`}</span>
            {t.body ? <Exact>{t.body}</Exact> : <p className="quiet">No more text than the title.</p>}
            {t.note && <Notice kind="warning">{t.note}</Notice>}
          </li>
        ))}
      </ol>
      {error && <Notice kind="error">{errorText(error)}</Notice>}
      <Row>
        <Button kind="primary" disabled={busy} onClick={() => { refuse.reset(); approve.mutate(plan.digest) }}>Approve this plan</Button>
        <Button disabled={busy} onClick={() => { approve.reset(); refuse.mutate(plan.tasks.map(t => t.id)) }}>Do not do this</Button>
      </Row>
      <p className="quiet">Not right? Tell Main Hermes in the chat what to change.</p>
    </Card>
  )
}

/** The plan of a goal: the exact task texts, approved once and together. */
import type { Goal, Plan } from '@workforce/protocol'
import { api } from '../api/client.ts'
import { keys, useAction, useAgentName } from '../api/queries.ts'
import { Button } from '../ui/Button.tsx'
import { errorText } from '../ui/Empty.tsx'
import { Exact } from '../ui/Exact.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Card } from '../ui/Page.tsx'
import css from './parts.module.css'

export function PlanCard({ goal, plan }: { goal: Goal; plan: Plan }) {
  const name = useAgentName(), title = (id: string) => plan.tasks.find(t => t.id === id)?.title ?? 'an earlier task'
  // The fingerprint stands for exactly the texts below. If they change before the click, the backend refuses and the new ones appear.
  const approve = useAction((digest: string) => api.approvePlan(goal.id, digest), keys.goals, keys.tasks)
  return (
    <Card label="Plan waiting for your approval">
      <p className={css.label}>Needs your OK</p>
      <h2>{plan.tasks.length === 1 ? 'Main Hermes planned 1 task' : `Main Hermes planned ${plan.tasks.length} tasks`}</h2>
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
      {approve.error && <Notice kind="error">{errorText(approve.error)}</Notice>}
      <Button kind="primary" disabled={approve.isPending} onClick={() => approve.mutate(plan.digest)}>Approve this plan</Button>
      <p className="quiet">Not right? Tell Main Hermes in the chat what to change, or archive single tasks.</p>
    </Card>
  )
}

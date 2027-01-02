/** What waits for the user is settled in the chat of the agent it comes from, wherever it began: requests, plans, tasks that stopped, and notes to keep. */
import { Link } from 'react-router'
import type { Task } from '@workforce/protocol'
import { api } from '../api/client.ts'
import { keys, useAction, useAgentName, useAgents, useGoal, useTask, useWaiting } from '../api/queries.ts'
import { Button } from '../ui/Button.tsx'
import { errorText, Failed } from '../ui/Empty.tsx'
import { Exact } from '../ui/Exact.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Card, Row } from '../ui/Page.tsx'
import { actionsFor, chatOf, STATES } from './board.ts'
import { DecisionCard } from './Decision.tsx'
import { chatAt } from './places.ts'
import { PlanCard } from './Plan.tsx'
import { SaveCard } from './Proposals.tsx'
import css from './parts.module.css'

/** `id` is the open chat: without one, what a Bot wants to remember can wait. And `shown` are the requests it shows by itself. */
export function Waiting({ agentId, id, busy, shown = [] }: { agentId: string; id?: string; /** An answer is being written there. */ busy?: boolean; shown?: string[] }) {
  const waiting = useWaiting(), agents = useAgents().data ?? [], mine = (from: string | null) => chatOf(from, agents)?.id === agentId, lead = agents.find(a => a.id === agentId)?.isDefault
  return (
    <>
      {waiting.failed && <Failed error={waiting.failed} onRetry={waiting.retry} />}
      {waiting.decisions.filter(d => mine(d.agentId) && !shown.includes(d.id)).map(d => <DecisionCard key={d.id} decision={d} here={!d.groupId && (!!d.taskId || d.conversationId === id)} />)}
      {lead && waiting.plans.map(goal => <WaitingPlan key={goal} id={goal} here={goal === id} />)}
      {[...waiting.stuck, ...waiting.held, ...waiting.stopped].filter(t => mine(t.assigneeId)).map(t => <StoppedTask key={t.id} task={t} />)}
      {id && !busy && <SaveCard proposals={waiting.memories.filter(p => mine(p.agentId))} />}
    </>
  )
}

function WaitingPlan({ id, here }: { id: string; here: boolean }) {
  const { data, error, refetch } = useGoal(id)
  if (!data) return error ? <Failed error={error} onRetry={() => void refetch()} /> : null
  return data.plan && <PlanCard goal={data} plan={data.plan}>{!here && <p>For: {data.goal} <Link to={chatAt(data.agentId, id)}>Open its chat</Link></p>}</PlanCard>
}

function StoppedTask({ task: t }: { task: Task }) {
  const name = useAgentName(), detail = useTask(t.id), { data } = detail, can = actionsFor(t), lists = [keys.tasks, keys.goals]
  const start = useAction((digest: string) => api.startTask(t.id, digest), ...lists), archive = useAction((_: null) => api.archiveTask(t.id), ...lists), error = start.error ?? archive.error, busy = start.isPending || archive.isPending
  return (
    <Card label={`Task: ${t.title}`}>
      <p className={css.label}>Task · {STATES[t.state].name}</p>
      <h2>{t.title}</h2>
      <p>{(data ?? t).blockReason ?? (t.assigneeId ? STATES[t.state].means : 'Nobody is assigned, so it cannot start. Ask Clusters to plan it again.')}</p>
      {data?.body && <details><summary>{t.assigneeId ? `What ${name(t.assigneeId)} is told` : 'What it says'}</summary><Exact>{data.body}</Exact></details>}
      {data?.note && <Notice kind="warning">{data.note}</Notice>}
      {detail.error && !data && <Failed error={detail.error} onRetry={() => void detail.refetch()} />}
      {error && <Notice kind="error">{errorText(error)}</Notice>}
      <Row>
        {can.start && <Button kind="primary" disabled={busy || !data} onClick={() => { archive.reset(); start.mutate(data!.digest) }}>{t.state === 'held' ? 'Approve and start' : 'Try again'}</Button>}
        <Button disabled={busy} onClick={() => { start.reset(); archive.mutate(null) }}>Archive</Button>
      </Row>
    </Card>
  )
}

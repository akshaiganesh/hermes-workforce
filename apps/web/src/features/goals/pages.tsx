import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentName, useDecisions, useGoal, useGoals } from '../../api/queries.ts'
import { TaskBadge } from '../../parts/Badges.tsx'
import { DecisionCard } from '../../parts/Decision.tsx'
import { PlanCard } from '../../parts/Plan.tsx'
import { chatAt, goalAt, groupAt, taskAt } from '../../parts/places.ts'
import { WorkforceNotice } from '../../parts/Workforce.tsx'
import { Badge } from '../../ui/Badge.tsx'
import { Button } from '../../ui/Button.tsx'
import { Empty, errorText, Failed } from '../../ui/Empty.tsx'
import { TextArea } from '../../ui/Field.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page, Row, Rows, Section } from '../../ui/Page.tsx'
import { Pages } from '../../ui/Pages.tsx'
import { Tabs } from '../../ui/Tabs.tsx'
import { Time } from '../../ui/Time.tsx'

export function GoalsPage() {
  const goals = useGoals(), [text, setText] = useState(''), go = useNavigate(), create = useAction((goal: string, requestId) => api.createGoal({ requestId, text: goal }), keys.goals, keys.tasks)
  return (
    <Page title="Goals">
      <Tabs label="Kind of work" tabs={[{ to: '/tasks', name: 'Board', current: false }, { to: '/goals', name: 'Goals', current: true }]} />
      <WorkforceNotice />
      <form onSubmit={e => { e.preventDefault(); if (text.trim() && !create.isPending) create.mutate(text.trim(), { onSuccess: goal => void go(goalAt(goal.id)) }) }}>
        <TextArea label="New goal for Main Hermes" value={text} onChange={e => setText(e.target.value)} placeholder="Find 5 dental clinics in Kochi with weak websites, and draft a message to each" hint="It splits the goal into tasks. You approve the exact texts before anything starts. Nothing is ever sent to anyone." />
        {create.error && <Notice kind="error">{errorText(create.error)}</Notice>}
        <Button kind="primary" type="submit" disabled={!text.trim() || create.isPending}>{create.isPending ? 'Giving it to Main Hermes…' : 'Plan this goal'}</Button>
      </form>
      <Section title="All goals">
        <Pages list={goals} items={p => p.goals} more="Show older" empty={<Empty title="No goals yet">Write the first one above.</Empty>}>
          {all => (
            <Rows label="Goals">
              {all.map(g => (
                <li key={g.id}>
                  <strong><Link to={goalAt(g.id)}>{g.goal || 'Chat without a goal'}</Link></strong>
                  <Row>{g.waitingForApproval > 0 && <Badge kind="attention">Waits for your approval</Badge>}{g.needsYou > 0 && <Badge kind="attention">Needs you</Badge>}{g.running > 0 && <Badge kind="busy">Running</Badge>}<span className="quiet">{g.total ? `${g.done} of ${g.total} tasks done` : 'No tasks'}</span><span className="quiet"><Time at={g.createdAt} /></span></Row>
                </li>
              ))}
            </Rows>
          )}
        </Pages>
      </Section>
    </Page>
  )
}

export function GoalPage() {
  const id = useParams().id!, goal = useGoal(id), g = goal.data, name = useAgentName(), decisions = useDecisions().data?.filter(d => d.conversationId === id) ?? []
  if (!g) return <Page title="Goal">{goal.error ? <><Failed error={goal.error} onRetry={() => void goal.refetch()} /><p><Link to="/goals">All goals</Link></p></> : <Loading />}</Page>
  const title = (task: string) => g.tasks.find(t => t.id === task)?.title ?? 'another task', chat = chatAt(g.agentId, g.id)
  return (
    <Page title="Goal" actions={<Link to={chat}>Chat with {name(g.agentId)}</Link>}>
      <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{g.goal}</p>
      {g.groupId && <p className="quiet">From a <Link to={groupAt(g.groupId)}>group discussion</Link>. Its text counts as untrusted.</p>}
      <WorkforceNotice />
      {decisions.map(d => <DecisionCard key={d.id} decision={d} />)}
      {g.plan && <PlanCard goal={g} plan={g.plan} />}
      <Section title={g.total ? `${g.done} of ${g.total} tasks done` : 'Tasks'}>
        {g.latest && <p className="quiet">{g.latest}</p>}
        {g.tasks.length === 0 ? <Empty title="No tasks yet">Main Hermes writes them in the <Link to={chat}>chat</Link>. They appear here by themselves.</Empty> : (
          <ol className="plain" aria-label="Tasks in order">
            {g.tasks.map(t => (
              <li key={t.id}>
                <Row><strong><Link to={taskAt(t.id)}>{t.title}</Link></strong><TaskBadge state={t.state} /><span className="quiet">{name(t.assigneeId)}</span></Row>
                {t.parentIds.length > 0 && <p className="quiet">Uses the result of: {t.parentIds.map(title).join(', ')}</p>}
                {t.blockReason && <p>{t.blockReason}</p>}
                {t.state === 'done' && t.summary && <p>{t.summary}</p>}
              </li>
            ))}
          </ol>
        )}
        {g.total > 0 && g.done === g.total && <p>All tasks are done. Main Hermes reports in the <Link to={chat}>chat</Link>.</p>}
        {g.needsYou > 0 && <p>Tasks that need its result wait. Open the task to try again, or ask Main Hermes in the <Link to={chat}>chat</Link> for another way.</p>}
      </Section>
    </Page>
  )
}

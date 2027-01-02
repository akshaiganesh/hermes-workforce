/** What agents want to remember or share, with the exact text. Nothing counts before the user accepts it. */
import { useState } from 'react'
import { Link } from 'react-router'
import { SHARED, type MemoryProposal } from '@workforce/protocol'
import { api } from '../api/client.ts'
import { keys, useAction, useAgentName } from '../api/queries.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { errorText } from '../ui/Empty.tsx'
import { Exact } from '../ui/Exact.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Card, Row } from '../ui/Page.tsx'
import { Time } from '../ui/Time.tsx'
import { taskAt } from './places.ts'
import css from './parts.module.css'

const useDecide = () => useAction(({ proposals, accept }: { proposals: MemoryProposal[]; accept: boolean }) => api.decideProposals(proposals, accept), keys.memory)
const CHANGE = { add: 'New', change: 'Correction', remove: 'Removal' }

function Proposal({ proposal: p, linked }: { proposal: MemoryProposal; linked?: boolean }) {
  const name = useAgentName()
  return (
    <>
      <Row><Badge kind="attention">{CHANGE[p.change]}</Badge><strong>{name(p.agentId)}</strong><span>{p.owner === SHARED ? 'for the whole team' : 'for its own memory'}</span><span className="quiet"><Time at={p.at} /></span>{linked && p.taskId && <Link to={taskAt(p.taskId)}>Task</Link>}</Row>
      {p.title && <p><strong>{p.title}</strong></p>}
      {p.oldText && <><p className="quiet">{p.change === 'remove' ? 'Would be removed:' : 'Now:'}</p><Exact>{p.oldText}</Exact></>}
      {p.text && <>{p.oldText && <p className="quiet">Would become:</p>}<Exact>{p.text}</Exact></>}
      {p.source && <p className="quiet">Source: {p.source}</p>}
      {p.outdated && <Notice kind="warning">What this would change is different by now. It cannot be accepted as it is.</Notice>}
    </>
  )
}
const failures = (data: { failed: { message: string }[] } | undefined) => data?.failed.length ? [...new Set(data.failed.map(f => f.message))].join(' ') : null

const WANTS = { add: 'wants to remember this', change: 'wants to update what it remembers', remove: 'wants to forget something' }

/** Inside a chat, for the one agent the user is teaching. Small, because the chat matters more: the exact words are one click away. */
export function SaveCard({ proposals }: { proposals: MemoryProposal[] }) {
  const name = useAgentName(), decide = useDecide(), problem = decide.error ? errorText(decide.error) : failures(decide.data), [first] = proposals, many = proposals.length > 1
  if (!first) return null
  const title = `${name(first.agentId)} ${many ? `wants to remember ${proposals.length} things` : WANTS[first.change]}`, settle = (accept: boolean) => decide.mutate({ proposals, accept })
  return (
    <Card label={title}>
      <h2>{title}</h2>
      {!many && first.change === 'add' && <p className={css.gist}>{first.text}</p>}
      <details><summary>{many || first.change !== 'add' ? 'See what changes' : 'Details'}</summary>{proposals.map(p => <Proposal key={`${p.id} ${p.digest}`} proposal={p} />)}</details>
      {problem && <Notice kind="error">{problem}</Notice>}
      <Row><Button kind="primary" disabled={decide.isPending} onClick={() => settle(true)}>{many ? 'Save all' : first.change === 'remove' ? 'Forget it' : 'Save'}</Button><Button disabled={decide.isPending} onClick={() => settle(false)}>{first.change === 'remove' && !many ? 'Keep it' : 'Don’t save'}</Button></Row>
    </Card>
  )
}

export function ReviewList({ proposals }: { proposals: MemoryProposal[] }) {
  // What was ticked is remembered with its fingerprint: a proposal that changed since loses its tick.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set()), mark = (p: MemoryProposal) => `${p.id} ${p.digest}`
  const chosen = proposals.filter(p => ticked.has(mark(p))), decide = useDecide(), problem = decide.error ? errorText(decide.error) : failures(decide.data)
  const run = (accept: boolean) => decide.mutate({ proposals: chosen, accept }, { onSuccess: () => setTicked(new Set()) })
  return (
    <>
      <p className="quiet">Read before you accept. A website can plant a sentence that sounds helpful, and the agent would follow it in every later task.</p>
      <ul className="plain">
        {proposals.map(p => (
          <li key={mark(p)}><Card>
            <label><input type="checkbox" checked={ticked.has(mark(p))} onChange={e => setTicked(old => { const now = new Set(old); if (e.target.checked) now.add(mark(p)); else now.delete(mark(p)); return now })} /> Select</label>
            <Proposal proposal={p} linked />
          </Card></li>
        ))}
      </ul>
      {problem && <Notice kind="error">{problem}</Notice>}
      <Row><Button kind="primary" disabled={!chosen.length || decide.isPending} onClick={() => run(true)}>Accept selected</Button><Button disabled={!chosen.length || decide.isPending} onClick={() => run(false)}>Refuse selected</Button><span className="quiet" role="status">{chosen.length} selected</span></Row>
    </>
  )
}

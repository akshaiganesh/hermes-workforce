/** One request from an agent, the same wherever it is shown: the exact action, what it can do, and the answer. */
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { Decision, DecisionState } from '@workforce/protocol'
import { api } from '../api/client.ts'
import { keys, useAction, useAgentName } from '../api/queries.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { errorText } from '../ui/Empty.tsx'
import { Exact, Inputs } from '../ui/Exact.tsx'
import { Choices, TextArea } from '../ui/Field.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Card, Row } from '../ui/Page.tsx'
import { Time } from '../ui/Time.tsx'
import { placeOf } from './places.ts'
import css from './parts.module.css'

export const ENDS: Record<DecisionState, { name: string; kind: 'good' | 'bad' | 'neutral' | 'attention' }> = {
  pending: { name: 'Waiting', kind: 'attention' }, approved: { name: 'Approved', kind: 'good' }, denied: { name: 'Denied', kind: 'neutral' }, answered: { name: 'Answered', kind: 'good' },
  expired: { name: 'Expired', kind: 'neutral' }, failed: { name: 'Approved, but it failed', kind: 'bad' }, closed: { name: 'Closed outside this app', kind: 'neutral' },
}

/** What exactly was asked. Shared by an open request and its history. */
export function Asked({ decision: d }: { decision: Decision }) {
  const more = d.details && typeof d.details === 'object' && Object.keys(d.details).length > 0
  return (
    <>
      {d.kind === 'question' ? <p><strong>{d.action}</strong></p> : <p>{d.consequence}</p>}
      {d.kind === 'approval' && <div className={css.asked}><span className="quiet">Exactly this:</span><Exact>{d.action}</Exact></div>}
      {d.args !== null && <Inputs value={d.args} />}
      {d.hidden && <Notice kind="warning">Something here looks like a secret and is hidden. You do not see the whole text.</Notice>}
      {d.reason && d.reason !== d.action && <p className="quiet">Reason: {d.reason}</p>}
      {d.why && d.why !== d.reason && <p className="quiet">{d.why}</p>}
      {more ? <details><summary>Technical details</summary><Inputs value={d.details} /></details> : null}
    </>
  )
}

/** `here` hides the link to the page it is already on. */
export function DecisionCard({ decision: d, here }: { decision: Decision; here?: boolean }) {
  const name = useAgentName(), place = placeOf(d), left = useSecondsLeft(d.expiresAt)
  const act = useAction((answer: { choice: string } | { answer: string }) => api.decide(d, answer), keys.decisions)
  const over = left === 0, busy = act.isPending || act.isSuccess
  return (
    <Card label={d.kind === 'question' ? `Question from ${name(d.agentId)}` : `Approval for ${name(d.agentId)}`}>
      <p className={css.label}>{d.kind === 'question' ? 'Needs your answer' : 'Needs your OK'}{left !== null && ` · ${over ? 'Expired' : `${clock(left)} left`}`}</p>
      <Row>
        <strong>{d.kind === 'question' ? `${name(d.agentId)} asks` : `${name(d.agentId)} wants to do this`}</strong>
        {!here && place && <Link to={place.to}>{place.name}</Link>}
      </Row>
      <Asked decision={d} />
      {act.error && <Notice kind="error">{errorText(act.error)}</Notice>}
      {d.kind === 'question' ? <Reply decision={d} disabled={busy || over} onAnswer={answer => act.mutate({ answer })} />
        : <Row>{d.choices.map(choice => <Button key={choice} kind={choice === 'deny' ? 'plain' : 'primary'} disabled={busy || over} onClick={() => act.mutate({ choice })}>{CHOICES[choice] ?? choice}</Button>)}</Row>}
    </Card>
  )
}
const CHOICES: Record<string, string> = { once: 'Allow once', deny: 'Don’t allow' }

function Reply({ decision: d, disabled, onAnswer }: { decision: Decision; disabled: boolean; onAnswer: (answer: string) => void }) {
  const [chosen, choose] = useState<string[]>([]), [text, setText] = useState('')
  const answer = [...chosen, text.trim()].filter(Boolean).join(', ')
  return (
    <form onSubmit={e => { e.preventDefault(); if (answer && !disabled) onAnswer(answer) }}>
      {d.choices.length > 0 && <Choices label={d.multiSelect ? 'Choose any' : 'Choose one'} one={!d.multiSelect} options={d.choices.map(c => ({ value: c, name: c }))} chosen={chosen} onChange={c => { choose(c); if (!d.multiSelect) setText('') }} />}
      <TextArea label={d.choices.length ? 'Or write your own answer' : 'Your answer'} rows={2} value={text} onChange={e => { setText(e.target.value); if (!d.multiSelect) choose([]) }} />
      <Button kind="primary" type="submit" disabled={disabled || !answer}>Send answer</Button>
    </form>
  )
}

export function DecisionRecord({ decision: d }: { decision: Decision }) {
  const name = useAgentName(), place = placeOf(d), end = ENDS[d.state]
  return (
    <li>
      <Row><Badge kind={end.kind}>{end.name}</Badge><strong>{name(d.agentId)}</strong><span className="quiet"><Time at={d.endedAt ?? d.createdAt} /></span>{place && <Link to={place.to}>{place.name}</Link>}</Row>
      <details><summary>{d.action.length > 140 ? `${d.action.slice(0, 140)}…` : d.action}</summary>
        <Asked decision={d} />
        {d.answeredBy && <p className="quiet">Answered on {d.answeredBy}{d.kind === 'question' && d.answer ? `: ${d.answer}` : ''}</p>}
      </details>
    </li>
  )
}

const clock = (seconds: number) => seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds} s`
function useSecondsLeft(until: number | null): number | null {
  const left = () => until === null ? null : Math.max(0, Math.ceil((until - Date.now()) / 1000)), [seconds, set] = useState(left)
  useEffect(() => { set(left()); if (until === null) return; const timer = setInterval(() => set(left()), 1000); return () => clearInterval(timer) }, [until])
  return seconds
}

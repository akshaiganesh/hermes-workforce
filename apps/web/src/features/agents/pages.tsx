import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Agent, AgentSetup } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useActivity, useAgents, useChats, useMemoryPlaces, useSetup, useTasks } from '../../api/queries.ts'
import { AgentBadge, TaskBadge } from '../../parts/Badges.tsx'
import { Avatar, moodOf } from '../../parts/Avatar.tsx'
import { agentAt, chatAt, memoryAt, placeOf, taskAt } from '../../parts/places.ts'
import { Timeline } from '../../parts/Timeline.tsx'
import { Button, LinkButton } from '../../ui/Button.tsx'
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx'
import { Empty, errorText, Failed } from '../../ui/Empty.tsx'
import { Exact } from '../../ui/Exact.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Facts, Page, Row, Rows, Section } from '../../ui/Page.tsx'
import { Time } from '../../ui/Time.tsx'
import css from './Agents.module.css'

/** What it does now, with a way there. The reason says why it cannot do more. */
function Now({ agent: a }: { agent: Agent }) {
  const place = a.activity && placeOf({ agentId: a.id, ...a.activity })
  return <>{a.statusReason}{place && <> <Link to={place.to}>Open</Link></>}</>
}

export function AgentsPage() {
  const agents = useAgents()
  return (
    <Page title="Agents">
      {agents.data?.length && agents.data.every(a => a.status === 'offline') ? <Notice kind="warning">Hermes is not connected, so every agent is offline. They are parts of one program, not separate ones.</Notice> : null}
      {agents.isPending ? <Loading /> : !agents.data ? <Failed error={agents.error} onRetry={() => void agents.refetch()} /> : agents.data.length === 0 ? <Empty title="No agents">Hermes does not report any.</Empty> : (
        <Rows label="Agents">
          {agents.data.map(a => (
            <li key={a.id} className={css.agent}><Avatar id={a.id} size={40} mood={moodOf(a.status)} /><div>
              <Row><strong><Link className="named" to={agentAt(a.id)}>{a.name}</Link></strong><AgentBadge status={a.status} />{a.lastActiveAt !== null && <span className="quiet">Last active <Time at={a.lastActiveAt} /></span>}</Row>
              {a.role && <p>{a.role}</p>}
              <p className="quiet"><Now agent={a} /></p>
            </div></li>
          ))}
        </Rows>
      )}
    </Page>
  )
}

export function AgentPage() {
  const id = useParams().id!, agents = useAgents(), a = agents.data?.find(x => x.id === id)
  if (agents.isPending) return <Loading />
  if (!agents.data) return <Page title="Agent"><Failed error={agents.error} onRetry={() => void agents.refetch()} /></Page>
  if (!a) return <Page title="Agent not found"><p>Hermes has no agent with this name. <Link to="/agents">All agents</Link></p></Page>
  return (
    <Page title={a.name} actions={a.enabled && <NewChat agentId={a.id} />}>
      <div className={css.face}><Avatar id={a.id} size={88} mood={moodOf(a.status)} /></div>
      <Facts facts={[['Status', <><AgentBadge status={a.status} /> <span className="quiet"><Now agent={a} /></span></>], ['Role', a.role], ['About', a.description !== a.role && a.description], ['Kind', KIND[a.kind]], ['Model', a.model], ['Last active', a.lastActiveAt !== null && <Time at={a.lastActiveAt} />], ['Memory', <Remembers owner={a.id} />]]} />
      <Setup id={a.id} />
      <Chats agentId={a.id} />
      <Tasks agentId={a.id} />
      <Recent agentId={a.id} />
    </Page>
  )
}

const KIND: Record<Agent['kind'], string> = { main: 'Main Hermes, your own assistant', built_in: 'One of the first three specialists', custom: 'A specialist you made', outside: 'A Hermes agent outside the team' }
const HANDS_IN: Record<NonNullable<AgentSetup['result']>, string> = { leads: 'Leads', decisions: 'Decisions', drafts: 'Drafts', findings: 'Findings' }

/** What it may and may not do, its instructions, and changing them. The backend decides what can be changed. */
function Setup({ id }: { id: string }) {
  const go = useNavigate(), [asking, ask] = useState<'off' | 'delete'>(), reload = [keys.agents, keys.setup, keys.tasks, keys.memory]
  const enable = useAction((on: boolean) => api.enableAgent(id, on), ...reload), remove = useAction((_: null) => api.deleteAgent(id), ...reload)
  const setup = useSetup(id, !remove.isPending && !remove.isSuccess), s = setup.data // once it is deleted there is nothing to ask for
  if (!s) return <Section title="Setup">{setup.error ? <Failed error={setup.error} onRetry={() => void setup.refetch()} /> : <Loading />}</Section>
  const close = () => { ask(undefined); enable.reset(); remove.reset() }
  return (
    <Section title="Setup" actions={<>
      {s.editable && <LinkButton to={`${agentAt(id)}/edit`}>Edit</LinkButton>}
      {s.editable && (s.enabled ? <Button onClick={() => ask('off')}>Switch off</Button> : <Button kind="primary" disabled={enable.isPending} onClick={() => enable.mutate(true)}>Switch on</Button>)}
      {s.deletable && <Button kind="danger" onClick={() => ask('delete')}>Delete</Button>}
    </>}>
      {s.why && <p className="quiet">{s.why}</p>}
      {s.problems.map(p => <Notice key={p} kind="error">{p}</Notice>)}
      {enable.error && !asking ? <Notice kind="error">{errorText(enable.error)}</Notice> : null}
      <Facts facts={[['It may', s.allowed.length > 0 && <List of={s.allowed} />], ['It can never', s.never.length > 0 && <List of={s.never} />], ['Hands in', s.result && HANDS_IN[s.result]], ['Most steps', s.maxSteps], ['Name in Hermes', s.id]]} />
      {s.instructions !== null && <details><summary>Instructions</summary><Exact>{s.instructions}</Exact></details>}
      {asking === 'off' && <ConfirmDialog title={`Switch off ${s.name}?`} action="Switch off" busy={enable.isPending} error={enable.error ? errorText(enable.error) : undefined} onClose={close} onConfirm={() => enable.mutate(false, { onSuccess: close })}>What it is doing now ends. It gets no more work and does not answer until you switch it on again. Nothing is deleted.</ConfirmDialog>}
      {asking === 'delete' && <ConfirmDialog title={`Delete ${s.name}?`} action="Delete agent" busy={remove.isPending} error={remove.error ? errorText(remove.error) : undefined} onClose={close} onConfirm={() => remove.mutate(null, { onSuccess: () => void go('/agents') })}>Its settings, notes, chats and history are removed from Hermes. A copy stays on this computer, in the folder workforce/deleted-agents of Hermes.</ConfirmDialog>}
    </Section>
  )
}
const List = ({ of }: { of: string[] }) => <ul className="plain">{of.map(x => <li key={x}>{x}</li>)}</ul>

function NewChat({ agentId }: { agentId: string }) {
  const go = useNavigate(), create = useAction((agent: string, requestId) => api.createChat(agent, { requestId }), keys.chats(agentId))
  return <>{create.error && <Notice kind="error">{errorText(create.error)}</Notice>}<Button kind="primary" disabled={create.isPending} onClick={() => create.mutate(agentId, { onSuccess: chat => void go(chatAt(agentId, chat.id)) })}>New chat</Button></>
}
function Remembers({ owner }: { owner: string }) {
  const place = useMemoryPlaces().data?.find(p => p.owner === owner)
  return place ? <Link to={memoryAt(owner)}>{place.entries} {place.entries === 1 ? 'entry' : 'entries'}</Link> : null
}
function Chats({ agentId }: { agentId: string }) {
  const chats = useChats(agentId, {}), rows = chats.data?.pages[0]?.conversations.slice(0, 5)
  return (
    <Section title="Recent chats" actions={<Link to={`/chats?agent=${encodeURIComponent(agentId)}`}>All chats</Link>}>
      {!rows ? chats.error ? <Failed error={chats.error} onRetry={() => void chats.refetch()} /> : <Loading /> : rows.length === 0 ? <p className="quiet">No chats yet.</p>
        : <Rows label="Recent chats">{rows.map(c => <li key={c.id}><Row><Link to={chatAt(agentId, c.id)}>{c.title || c.preview || 'New chat'}</Link><span className="quiet"><Time at={c.updatedAt} /></span></Row></li>)}</Rows>}
    </Section>
  )
}
function Tasks({ agentId }: { agentId: string }) {
  const tasks = useTasks(), mine = tasks.data?.filter(t => t.assigneeId === agentId)
  if (!mine?.length) return null
  return <Section title="Tasks" actions={<Link to="/tasks">Board</Link>}><Rows label="Tasks">{mine.slice(0, 10).map(t => <li key={t.id}><Row><Link to={taskAt(t.id)}>{t.title}</Link><TaskBadge state={t.state} /></Row></li>)}</Rows></Section>
}
function Recent({ agentId }: { agentId: string }) {
  const items = useActivity({ agentId }, 10).data?.pages[0]?.items
  return items?.length ? <Section title="Recent activity" actions={<Link to={`/activity?agent=${encodeURIComponent(agentId)}`}>All activity</Link>}><Timeline items={items} /></Section> : null
}

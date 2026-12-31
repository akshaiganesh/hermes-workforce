import { Link, useNavigate, useParams } from 'react-router'
import type { Agent } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useActivity, useAgents, useChats, useMemoryPlaces, useTasks } from '../../api/queries.ts'
import { AgentBadge, TaskBadge } from '../../parts/Badges.tsx'
import { agentAt, chatAt, memoryAt, placeOf, taskAt } from '../../parts/places.ts'
import { Timeline } from '../../parts/Timeline.tsx'
import { Button } from '../../ui/Button.tsx'
import { Empty, errorText, Failed } from '../../ui/Empty.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Facts, Page, Row, Rows, Section } from '../../ui/Page.tsx'
import { Time } from '../../ui/Time.tsx'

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
            <li key={a.id}>
              <Row><strong><Link to={agentAt(a.id)}>{a.name}</Link></strong><AgentBadge status={a.status} />{a.lastActiveAt !== null && <span className="quiet">Last active <Time at={a.lastActiveAt} /></span>}</Row>
              {a.role && <p>{a.role}</p>}
              <p className="quiet"><Now agent={a} /></p>
            </li>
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
    <Page title={a.name} actions={<NewChat agentId={a.id} />}>
      <Facts facts={[['Status', <><AgentBadge status={a.status} /> <span className="quiet"><Now agent={a} /></span></>], ['Role', a.role], ['About', a.description], ['Model', a.model], ['Last active', a.lastActiveAt !== null && <Time at={a.lastActiveAt} />], ['Memory', <Remembers owner={a.id} />]]} />
      <Chats agentId={a.id} />
      <Tasks agentId={a.id} />
      <Recent agentId={a.id} />
    </Page>
  )
}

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

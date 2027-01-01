import { useCallback, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import type { Message, ToolCall } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentName, useAgents, useChats, useGoal, useMessages, useProposals } from '../../api/queries.ts'
import type { OpenedConversation } from '../../live/conversation.ts'
import { useOpenConversation } from '../../live/LiveProvider.tsx'
import { Avatar, moodOf } from '../../parts/Avatar.tsx'
import { AgentBadge } from '../../parts/Badges.tsx'
import { Bubble, Moment, needsMoment, runOf, Thinking, type Line } from '../../parts/Bubble.tsx'
import { ChatFrame } from '../../parts/ChatFrame.tsx'
import { Composer } from '../../parts/Composer.tsx'
import { DecisionCard } from '../../parts/Decision.tsx'
import { Pane } from '../../parts/pane.tsx'
import { PlanCard } from '../../parts/Plan.tsx'
import { agentAt, chatAt, draftAt, goalAt, memoryAt } from '../../parts/places.ts'
import { SaveCard } from '../../parts/Proposals.tsx'
import { StartChat } from '../../parts/StartChat.tsx'
import { useBottom } from '../../parts/useBottom.ts'
import { WorkforceNotice } from '../../parts/Workforce.tsx'
import { Button } from '../../ui/Button.tsx'
import { errorText, Failed } from '../../ui/Empty.tsx'
import { Exact, Inputs } from '../../ui/Exact.tsx'
import { Field } from '../../ui/Field.tsx'
import { FormDialog } from '../../ui/FormDialog.tsx'
import { Icon } from '../../ui/Icon.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Markdown } from '../../ui/Markdown.tsx'
import { More } from '../../ui/More.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page } from '../../ui/Page.tsx'
import { formatShort } from '../../ui/Time.tsx'
import { chatTitle } from './Chats.tsx'
import parts from '../../parts/parts.module.css'
import css from './Chat.module.css'

export function ChatPage() {
  const { agentId, id } = useParams() as { agentId: string; id: string }
  return <Chat key={`${agentId} ${id}`} agentId={agentId} id={id} />
}

/** A chat before its first message. */
export function DraftPage() {
  const agentId = useParams().agentId!, agents = useAgents(), a = agents.data?.find(x => x.id === agentId), name = useAgentName()(agentId)
  if (agents.isPending) return <Loading />
  if (!a) return <Page title="Chat">{agents.error ? <Failed error={agents.error} onRetry={() => void agents.refetch()} /> : <p>Hermes has no agent with this name. <Link to="/agents">All agents</Link></p>}</Page>
  return (
    <ChatFrame title="New chat" who={name} face={<Avatar id={agentId} size={18} mood={moodOf(a.status)} />} details="Chat details" dock={a.enabled ? <StartChat key={agentId} agentId={agentId} ready /> : <Notice kind="warning">This agent is switched off, so it does not answer. <Link to={agentAt(agentId)}>Switch it on</Link></Notice>}>
      <Hello agentId={agentId}>{a.role ?? a.description}</Hello>
      <Pane label="Chat details"><About agentId={agentId} /></Pane>
    </ChatFrame>
  )
}
const Hello = ({ agentId, children }: { agentId: string; children: ReactNode }) => <div className={parts.hello}><Avatar id={agentId} size={72} /><strong>{useAgentName()(agentId)}</strong><p className="quiet">{children}</p></div>

function Chat({ agentId, id }: { agentId: string; id: string }) {
  const client = useQueryClient(), name = useAgentName(), history = useMessages(agentId, id), agent = useAgents().data?.find(a => a.id === agentId)
  const reload = useCallback(() => client.invalidateQueries({ queryKey: keys.messages(agentId, id) }), [client, agentId, id])
  const open = useOpenConversation(agentId, id, reload), { state } = open, proposals = useProposals().data?.filter(p => p.agentId === agentId && (p.conversationId === null || p.conversationId === id)) ?? []
  const messages = history.data?.pages.toReversed().flatMap(p => p.messages) ?? [], end = useBottom<HTMLDivElement>([history.data, open])
  const current = useChats(agentId, {}), old = useChats(agentId, { archived: true }), about = [current, old].flatMap(l => l.data?.pages.flatMap(p => p.conversations) ?? []).find(c => c.id === id)
  const stop = useAction((_: null) => api.interrupt(agentId, id)), go = useNavigate(), sent = (useLocation().state as { asked?: string } | null)?.asked, lastAsked = messages.findLast(m => m.role === 'user')?.text
  if (open.error && !state) return <Page title="Chat"><Notice kind="error">{open.error.message}</Notice><p><Link to="/chats">All chats</Link></p></Page>
  const dock = !state ? null : state.readOnly ? <Notice kind="warning">{state.readOnly}</Notice> : state.lost.length > 0 ? (
    <Notice kind="warning">Hermes stopped while {name(agentId)} was working on your last message, so this chat cannot go on. Part of the work may be done; nothing was repeated. <Link to={`/chats?agent=${agentId}`}>Start a new chat</Link></Notice>
  ) : (
    <>
      {stop.error && <Notice kind="error">{errorText(stop.error)}</Notice>}
      <Composer ready label={`Message ${name(agentId)}`} action={state.running ? 'Send after this' : 'Send'} stop={state.running ? { busy: stop.isPending, onStop: () => stop.mutate(null) } : undefined}
        more={[{ name: 'Give Main Hermes a goal', icon: 'flag', onChoose: () => void go('/goals') }, { name: 'Write a task', icon: 'tasks', onChoose: () => void go('/tasks/new') }]}
        attach={file => api.attach(agentId, id, file)} onSend={(message, requestId) => api.send(agentId, id, { requestId, ...message })} />
    </>
  )
  return (
    // Never the preview: it is the last answer. Hermes lets its model write the title too, so the browser tab is named after the agent: what an agent writes must not name the page.
    <ChatFrame title={about?.title || 'Chat'} tab={name(agentId)} who={name(agentId)} face={<Avatar id={agentId} size={18} mood={state?.running ? 'working' : moodOf(agent?.status)} />} details="Chat details" dock={dock}>
      {state?.workforce && <WorkforceNotice />}
      {history.isPending ? <Loading /> : !history.data ? <Failed error={history.error} onRetry={() => void history.refetch()} /> : (
        <>
          <More hasMore={history.hasNextPage} loading={history.isFetchingNextPage} error={history.isFetchNextPageError ? history.error : null} onMore={() => void history.fetchNextPage()}>Show older messages</More>
          {messages.length === 0 && state && !state.running && !open.finishing && <Hello agentId={agentId}>Nothing said yet.{state.workforce && ' Here it can also plan and give work to the team. It keeps all its own tools.'}</Hello>}
          <ol className={parts.messages} aria-label="Messages">{messages.map((m, i) => <Said key={m.id} message={m} before={messages[i - 1]} after={messages[i + 1]} agentId={agentId} />)}</ol>
        </>
      )}
      <Turn open={open} agentId={agentId} asked={open.asked ?? (lastAsked === undefined ? sent : undefined)} lastAsked={lastAsked} />
      {state?.workforce && <GoalOf id={id} />}
      {state?.decisions.map(d => <DecisionCard key={d.id} decision={d} here />)}
      {proposals.map(p => <SaveCard key={`${p.id} ${p.digest}`} proposal={p} />)}
      {open.failure && <Notice kind="error">{name(agentId)} failed: {open.failure} Your message is kept. You can send it again.</Notice>}
      {open.error && <Notice kind="error">{open.error.message}</Notice>}
      {state?.queued.map(q => <p key={q.requestId} className={css.queued}><span className="quiet">Next:</span> {q.text}</p>)}
      {!state && <Loading />}
      <div ref={end} />
      <Pane label="Chat details"><About agentId={agentId} id={id} actions={<Change agentId={agentId} id={id} title={about?.title ?? ''} archived={about?.archived ?? false} />} /></Pane>
    </ChatFrame>
  )
}

const line = (m: Message | undefined): Line | undefined => m && { side: m.role === 'user' || m.role === 'agent' ? m.role : 'other', who: null, at: m.at }
function Said({ message: m, before, after, agentId }: { message: Message; before: Message | undefined; after: Message | undefined; agentId: string }) {
  const name = useAgentName()(agentId), moment = needsMoment(m.at, before && before.at), { first, last } = runOf(line(m)!, moment ? undefined : line(before), line(after))
  return (
    <li data-role={m.role} data-first={first} data-last={last}>
      {moment && <Moment at={m.at!} />}
      {m.role === 'tool' && m.tool ? <Tool tool={m.tool} /> : m.role === 'notice' ? <p className={`quiet ${css.notice}`}>{m.text}</p> : <Bubble side={m.role === 'user' ? 'user' : 'agent'} name={m.role === 'user' ? 'You' : name} at={m.at}>{m.role === 'user' ? m.text : <Markdown>{m.text}</Markdown>}</Bubble>}
    </li>
  )
}

function Tool({ tool, ended, running }: { tool: ToolCall; ended?: { ok: boolean; result: string } | undefined; running?: boolean }) {
  const has = tool.args && typeof tool.args === 'object' && Object.keys(tool.args).length > 0, failed = ended && !ended.ok
  return (
    <details className={css.tool}>
      <summary className={failed ? css.failed : undefined}><Icon name={ended ? failed ? 'close' : 'check' : 'tool'} size={14} /><span>{running && !ended ? 'Using' : 'Used'} {tool.name}{tool.summary && `: ${tool.summary}`}{failed && ' (failed)'}</span></summary>
      {has ? <Inputs value={tool.args} /> : <p>No inputs.</p>}
      {ended && ended.result && <><p>Result:</p><Exact>{ended.result}</Exact></>}
    </details>
  )
}

/** The turn being answered now, or just finished and not in the history yet. */
function Turn({ open, agentId, asked, lastAsked }: { open: OpenedConversation; agentId: string; asked: string | undefined; lastAsked: string | undefined }) {
  const turn = open.state?.live ?? open.finishing, running = open.state?.running ?? false, agent = useAgentName()(agentId), using = turn?.tools.findLast(t => !open.ended[t.id])
  if (!turn && !running) return null
  return (
    <>
      {asked && asked !== lastAsked && <div className={css.asked}><Bubble side="user" name="You">{asked}</Bubble></div>}
      <div className={css.live} data-testid="live" aria-busy={running}>
        {open.thinking && <details className={css.thoughts} open={!turn?.text}><summary>Thoughts</summary><p>{open.thinking}</p></details>}
        {turn?.tools.map(t => <Tool key={t.id} tool={t} ended={open.ended[t.id]} running={running} />)}
        {open.notes.map((n, i) => <p key={i} className={`quiet ${css.notice}`}>{n}</p>)}
        {turn?.text && <Bubble side="agent" name={agent}><Markdown>{turn.text}</Markdown></Bubble>}
        {running && (open.state?.decisions.length ? <Thinking id={agentId} mood="waiting">Waiting for you</Thinking> : turn?.text ? <Thinking id={agentId} mood="writing">Writing</Thinking> : using ? <Thinking id={agentId} mood="working">Working</Thinking> : <Thinking id={agentId}>Thinking</Thinking>)}
      </div>
    </>
  )
}

function GoalOf({ id }: { id: string }) {
  const { data } = useGoal(id)
  if (!data?.total) return null
  return <><p className={css.goal}><Link to={goalAt(id)}>{data.done} of {data.total} {data.total === 1 ? 'task' : 'tasks'} done</Link>{data.latest && <span className="quiet"> {data.latest}</span>}</p>{data.plan && <PlanCard goal={data} plan={data.plan} />}</>
}

const RECENT = 8
/** Who this is, and the other chats with the same agent. */
function About({ agentId, id, actions }: { agentId: string; id?: string; actions?: ReactNode }) {
  const a = useAgents().data?.find(x => x.id === agentId), chats = useChats(agentId, {}).data?.pages[0]?.conversations ?? []
  return (
    <>
      <div className={parts.face}>
        <Avatar id={agentId} size={72} mood={moodOf(a?.status)} /><strong>{a?.name ?? agentId}</strong>
        {a && <p><AgentBadge status={a.status} /></p>}
        {(a?.role ?? a?.description) && <p className="quiet">{a?.role ?? a?.description}</p>}
      </div>
      {actions}
      <h2>Chats</h2>
      <ul className={parts.items} aria-label="Chats with this agent">
        {a?.enabled && id && <li><Link to={draftAt(agentId)}><Icon name="plus" /><span className={parts.words}><span>Start another one</span></span></Link></li>}
        {chats.slice(0, RECENT).map(c => <li key={c.id}><Link to={chatAt(agentId, c.id)} aria-current={c.id === id ? 'true' : undefined}><Icon name={c.running ? 'activity' : 'chat'} /><span className={parts.words}><span>{chatTitle(c)}</span><span className="quiet">{c.running ? 'Working' : c.updatedAt !== null ? formatShort(c.updatedAt) : ''}</span></span></Link></li>)}
      </ul>
      <h2>More</h2>
      <ul className={parts.items}>
        <li><Link to={agentAt(agentId)}><Icon name="agents" />Profile and setup</Link></li>
        <li><Link to={memoryAt(agentId)}><Icon name="memory" />What it remembers</Link></li>
        <li><Link to={`/activity?agent=${encodeURIComponent(agentId)}`}><Icon name="activity" />What it did</Link></li>
      </ul>
    </>
  )
}

function Change({ agentId, id, title, archived }: { agentId: string; id: string; title: string; archived: boolean }) {
  const [renaming, rename] = useState(false), [wanted, setWanted] = useState(title)
  const save = useAction((change: { title?: string; archived?: boolean }, requestId) => api.updateChat(agentId, id, { requestId, ...change }), keys.chats(agentId)), close = () => { rename(false); save.reset() }
  return (
    <>
      {save.error && !renaming && <Notice kind="error">{errorText(save.error)}</Notice>}
      <div className={parts.acts}>
        <Button onClick={() => { setWanted(title); rename(true) }}>Rename</Button>
        <Button disabled={save.isPending} onClick={() => save.mutate({ archived: !archived })}>{archived ? 'Restore' : 'Archive'}</Button>
      </div>
      {renaming && <FormDialog title="Rename this chat" action="Save" busy={save.isPending} disabled={!wanted.trim()} error={save.error} onClose={close} onSubmit={() => save.mutate({ title: wanted.trim() }, { onSuccess: close })}><Field label="Name" maxLength={200} value={wanted} onChange={e => setWanted(e.target.value)} /></FormDialog>}
    </>
  )
}

import { memo, useCallback, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useParams } from 'react-router'
import type { Agent, Message, ToolCall } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentName, useAgents, useArchivedTasks, useChats, useMessages, useTasks } from '../../api/queries.ts'
import type { OpenedConversation } from '../../live/conversation.ts'
import { useOpenConversation } from '../../live/LiveProvider.tsx'
import { aboutOf } from '../../parts/about.ts'
import { Avatar, moodOf } from '../../parts/Avatar.tsx'
import { Bubble, Moment, needsMoment, runOf, Thinking, type Line } from '../../parts/Bubble.tsx'
import { ChatFrame } from '../../parts/ChatFrame.tsx'
import { Composer, type Stop } from '../../parts/Composer.tsx'
import { DecisionCard } from '../../parts/Decision.tsx'
import { AgentDetails } from '../../parts/Details.tsx'
import { Exchange, ToldLine } from '../../parts/Exchange.tsx'
import { isTold, misses, rowsOf, type Row } from '../../parts/handoffs.ts'
import { draftAt } from '../../parts/places.ts'
import { StartChat } from '../../parts/StartChat.tsx'
import { useBottom } from '../../parts/useBottom.ts'
import { Waiting } from '../../parts/Waiting.tsx'
import { WorkforceNotice } from '../../parts/Workforce.tsx'
import { Button } from '../../ui/Button.tsx'
import { errorText, Failed } from '../../ui/Empty.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Markdown } from '../../ui/Markdown.tsx'
import { More } from '../../ui/More.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page } from '../../ui/Page.tsx'
import parts from '../../parts/parts.module.css'
import css from './Chat.module.css'

export function ChatPage() {
  const { agentId, id } = useParams() as { agentId: string; id: string }
  return <Chat key={`${agentId} ${id}`} agentId={agentId} id={id} />
}

/** A chat before its first message. */
export function DraftPage() {
  const agentId = useParams().agentId!, agents = useAgents(), a = agents.data?.find(x => x.id === agentId), name = useAgentName()(agentId), task = useStopTask(a)
  if (agents.isPending) return <Loading />
  if (!a) return <Page title="Chat">{agents.error ? <Failed error={agents.error} onRetry={() => void agents.refetch()} /> : <p>Hermes has no agent with this name.</p>}</Page>
  return (
    <ChatFrame name={name} face={<Avatar id={agentId} size={24} mood={moodOf(a.status)} />} dock={a.enabled ? <>{task.problem}<StartChat key={agentId} agentId={agentId} ready stop={task.stop} /></> : <SwitchedOff id={agentId} />}>
      <Hello agentId={agentId}>{aboutOf(a)}</Hello>
      <Arrived agentId={agentId} />
      <Waiting agentId={agentId} />
      <AgentDetails agentId={agentId} />
    </ChatFrame>
  )
}

/** What other agents told a Bot that the user never wrote to. Once it has a chat, that one shows it. */
function Arrived({ agentId }: { agentId: string }) {
  const { rows, exchange, open } = useRows(agentId, '', NONE, useChats(agentId, {}).data?.pages[0]?.conversations.length === 0)
  return <>{rows.length > 0 && <ol className={parts.messages} aria-label="Messages">{rows.map((r, i) => <Said key={r.id} row={r} before={rows[i - 1]} after={rows[i + 1]} agentId={agentId} onOpen={open} />)}</ol>}{exchange}</>
}
const NONE: Message[] = []

function SwitchedOff({ id }: { id: string }) {
  const on = useAction((_: null) => api.enableAgent(id, true), keys.agents, keys.setup)
  return <>{on.error && <Notice kind="error">{errorText(on.error)}</Notice>}<Notice kind="warning">This Bot is switched off, so it does not answer. <Button disabled={on.isPending} onClick={() => on.mutate(null)}>Switch it on</Button></Notice></>
}
/** An agent can be busy with a task of the team. Its chat is the place to stop that too. */
function useStopTask(agent: Agent | undefined): { stop: Stop | undefined; problem: ReactNode } {
  const taskId = agent?.status === 'busy' ? agent.activity?.taskId : null, stop = useAction((id: string) => api.stopTask(id), keys.tasks, keys.goals, keys.agents)
  return { stop: taskId ? { what: 'its task', busy: stop.isPending, onStop: () => stop.mutate(taskId) } : undefined, problem: stop.error && <Notice kind="error">{errorText(stop.error)}</Notice> }
}

const Hello = ({ agentId, children }: { agentId: string; children: ReactNode }) => <div className={parts.hello}><Avatar id={agentId} size={72} /><strong>{useAgentName()(agentId)}</strong><p className="quiet">{children}</p></div>

function Chat({ agentId, id }: { agentId: string; id: string }) {
  const client = useQueryClient(), name = useAgentName(), history = useMessages(agentId, id), agent = useAgents().data?.find(a => a.id === agentId)
  const reload = useCallback(() => client.invalidateQueries({ queryKey: keys.messages(agentId, id) }), [client, agentId, id])
  const open = useOpenConversation(agentId, id, reload), { state } = open, task = useStopTask(agent)
  const messages = useMemo(() => history.data?.pages.toReversed().flatMap(p => p.messages) ?? [], [history.data]), { rows, exchange, open: show } = useRows(agentId, id, messages, !history.hasNextPage), end = useBottom<HTMLDivElement>([history.data, open])
  const stop = useAction((_: null) => api.interrupt(agentId, id)), sent = (useLocation().state as { asked?: string } | null)?.asked, lastAsked = messages.findLast(m => m.role === 'user')?.text
  if (open.error && !state) return <Page title="Chat"><Notice kind="error">{open.error.message}</Notice><p><Link to={draftAt(agentId)}>Start a new chat</Link></p></Page>
  const dock = !state ? null : state.readOnly ? <Notice kind="warning">{state.readOnly}</Notice> : state.lost.length > 0 ? (
    <Notice kind="warning">Hermes stopped while {name(agentId)} was working on your last message, so this chat cannot go on. Part of the work may be done; nothing was repeated. <Link to={draftAt(agentId)}>Start a new chat</Link></Notice>
  ) : agent && !agent.enabled ? <SwitchedOff id={agentId} /> : (
    <>
      {task.problem}
      {stop.error && <Notice kind="error">{errorText(stop.error)}</Notice>}
      <Composer ready label={`Message ${name(agentId)}`} action={state.running ? 'Send after this' : 'Send'} stop={state.running ? { busy: stop.isPending, onStop: () => stop.mutate(null) } : task.stop}
        attach={file => api.attach(agentId, id, file)} onSend={(message, requestId) => api.send(agentId, id, { requestId, ...message })} />
    </>
  )
  return (
    <ChatFrame name={name(agentId)} face={<Avatar id={agentId} size={24} mood={state?.running ? 'working' : moodOf(agent?.status)} />} dock={dock}>
      {state?.workforce && <WorkforceNotice />}
      {history.isPending ? <Loading /> : !history.data ? <Failed error={history.error} onRetry={() => void history.refetch()} /> : (
        <>
          <More hasMore={history.hasNextPage} loading={history.isFetchingNextPage} error={history.isFetchNextPageError ? history.error : null} onMore={() => void history.fetchNextPage()}>Show older messages</More>
          {messages.length === 0 && state && !state.running && !open.finishing && <Hello agentId={agentId}>{aboutOf(agent)}</Hello>}
          <ol className={parts.messages} aria-label="Messages">{rows.map((r, i) => <Said key={r.id} row={r} before={rows[i - 1]} after={rows[i + 1]} agentId={agentId} onOpen={show} />)}</ol>
        </>
      )}
      <Turn open={open} agentId={agentId} asked={open.asked ?? (lastAsked === undefined ? sent : undefined)} lastAsked={lastAsked} />
      {state?.decisions.map(d => <DecisionCard key={d.id} decision={d} here />)}
      <Waiting agentId={agentId} id={id} shown={state?.decisions.map(d => d.id) ?? []} />
      {open.failure && <Notice kind="error">{name(agentId)} failed: {open.failure} Your message is kept. You can send it again.</Notice>}
      {open.error && <Notice kind="error">{open.error.message}</Notice>}
      {state?.queued.map(q => <p key={q.requestId} className={css.queued}><span className="quiet">Next:</span> {q.text}</p>)}
      {!state && <Loading />}
      <div ref={end} />
      <AgentDetails agentId={agentId} id={id} />
      {exchange}
    </ChatFrame>
  )
}

/** What was said, with the lines about other agents in between, and the exchange that such a line opens. */
function useRows(agentId: string, id: string, messages: Message[], whole: boolean) {
  const board = useTasks().data, old = useArchivedTasks(!!board && misses(messages, board)).data, newest = (useChats(agentId, {}).data?.pages[0]?.conversations[0]?.id ?? id) === id, [peer, open] = useState<string>()
  const rows = useMemo(() => rowsOf({ agentId, id, messages, tasks: [...board ?? [], ...old ?? []], newest, whole }), [agentId, id, messages, board, old, newest, whole])
  return { rows, open, exchange: peer && <Exchange key={peer} self={agentId} peer={peer} onClose={() => open(undefined)} /> }
}

const line = (r: Row | undefined): Line | undefined => r && { side: !isTold(r) && (r.role === 'user' || r.role === 'agent') ? r.role : 'other', who: null, at: r.at }
/** Drawn again only when it changes itself, not with every word of the answer below it. */
const Said = memo(({ row: m, before, after, agentId, onOpen }: { row: Row; before: Row | undefined; after: Row | undefined; agentId: string; onOpen: (peer: string) => void }) => {
  const name = useAgentName()(agentId), moment = needsMoment(m.at, before && before.at), { first, last } = runOf(line(m)!, moment ? undefined : line(before), line(after))
  return (
    <li data-role={isTold(m) ? 'told' : m.role} data-first={first} data-last={last}>
      {moment && <Moment at={m.at!} />}
      {isTold(m) ? <ToldLine told={m} onOpen={onOpen} /> : m.role === 'notice' ? <p className={`quiet ${css.notice}`}>{m.text}</p> : <Bubble aloud={m.role === 'user' || !m.text.trim() ? undefined : m.text} side={m.role === 'user' ? 'user' : 'agent'} name={m.role === 'user' ? 'You' : name} at={m.at}>{m.role === 'user' ? m.text : <Markdown>{m.text}</Markdown>}</Bubble>}
    </li>
  )
})

/** The turn being answered now, or just finished and not in the history yet. */
function Turn({ open, agentId, asked, lastAsked }: { open: OpenedConversation; agentId: string; asked: string | undefined; lastAsked: string | undefined }) {
  const turn = open.state?.live ?? open.finishing, running = open.state?.running ?? false, agent = useAgentName()(agentId), using = turn?.tools.findLast(t => !open.ended[t.id])
  if (!turn && !running) return null
  return (
    <>
      {asked && asked !== lastAsked && <div className={css.asked}><Bubble side="user" name="You">{asked}</Bubble></div>}
      <div className={css.live} data-testid="live" aria-busy={running}>
        {open.notes.map((n, i) => <p key={i} className={`quiet ${css.notice}`}>{n}</p>)}
        {turn?.text && <Bubble side="agent" name={agent}><Markdown>{turn.text}</Markdown></Bubble>}
        {running && (open.state?.decisions.length ? <Thinking id={agentId} mood="waiting">Waiting for you</Thinking> : turn?.text ? <Thinking id={agentId} mood="writing">Writing</Thinking> : using ? <Thinking id={agentId} mood="working">{doing(using)}</Thinking> : <Thinking id={agentId}>Thinking</Thinking>)}
      </div>
    </>
  )
}

/** What an agent does now, in a few words. The name of the tool is its own. */
const doing = (t: ToolCall) => t.summary ? `Using ${t.name}: ${t.summary}`.slice(0, 90) : `Using ${t.name}`

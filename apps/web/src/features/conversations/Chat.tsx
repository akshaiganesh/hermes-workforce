import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import type { Message, ToolCall } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentName, useChats, useGoal, useMessages, useProposals } from '../../api/queries.ts'
import type { OpenedConversation } from '../../live/conversation.ts'
import { useOpenConversation } from '../../live/LiveProvider.tsx'
import { Composer } from '../../parts/Composer.tsx'
import { DecisionCard } from '../../parts/Decision.tsx'
import { PlanCard } from '../../parts/Plan.tsx'
import { agentAt, goalAt } from '../../parts/places.ts'
import { SaveCard } from '../../parts/Proposals.tsx'
import { useBottom } from '../../parts/useBottom.ts'
import { WorkforceNotice } from '../../parts/Workforce.tsx'
import { Button } from '../../ui/Button.tsx'
import { errorText, Failed } from '../../ui/Empty.tsx'
import { Exact, Inputs } from '../../ui/Exact.tsx'
import { Field } from '../../ui/Field.tsx'
import { FormDialog } from '../../ui/FormDialog.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Markdown } from '../../ui/Markdown.tsx'
import { More } from '../../ui/More.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page, Row } from '../../ui/Page.tsx'
import { Time } from '../../ui/Time.tsx'
import { chatTitle } from './Chats.tsx'
import css from './Chat.module.css'

export function ChatPage() {
  const { agentId, id } = useParams() as { agentId: string; id: string }
  return <Chat key={`${agentId} ${id}`} agentId={agentId} id={id} />
}

function Chat({ agentId, id }: { agentId: string; id: string }) {
  const client = useQueryClient(), name = useAgentName(), history = useMessages(agentId, id)
  const reload = useCallback(() => client.invalidateQueries({ queryKey: keys.messages(agentId, id) }), [client, agentId, id])
  const open = useOpenConversation(agentId, id, reload), { state } = open, proposals = useProposals().data?.filter(p => p.agentId === agentId && (p.conversationId === null || p.conversationId === id)) ?? []
  const messages = history.data?.pages.toReversed().flatMap(p => p.messages) ?? [], end = useBottom<HTMLDivElement>([history.data, open])
  const current = useChats(agentId, {}), old = useChats(agentId, { archived: true }), about = [current, old].flatMap(l => l.data?.pages.flatMap(p => p.conversations) ?? []).find(c => c.id === id)
  if (open.error && !state) return <Page title="Chat"><Notice kind="error">{open.error.message}</Notice><p><Link to="/chats">All chats</Link></p></Page>
  return (
    <Page title={about ? chatTitle(about) : `Chat with ${name(agentId)}`} actions={<Header agentId={agentId} id={id} title={about?.title ?? ''} archived={about?.archived ?? false} />}>
      <p className="quiet">With <Link to={agentAt(agentId)}>{name(agentId)}</Link>{state?.workforce ? '. In this app it plans and gives work to specialists. For files, the terminal or the web, use Telegram or the terminal.' : ''}</p>
      {state?.workforce && <WorkforceNotice />}
      {state?.workforce && <GoalOf id={id} />}
      {history.isPending ? <Loading /> : !history.data ? <Failed error={history.error} onRetry={() => void history.refetch()} /> : (
        <>
          <More hasMore={history.hasNextPage} loading={history.isFetchingNextPage} error={history.isFetchNextPageError ? history.error : null} onMore={() => void history.fetchNextPage()}>Show older messages</More>
          {messages.length === 0 && state && !state.running && !open.finishing && <p className="quiet">Nothing said yet.</p>}
          <ol className={css.messages} aria-label="Messages">{messages.map(m => <Said key={m.id} message={m} agent={name(agentId)} />)}</ol>
        </>
      )}
      <Turn open={open} agent={name(agentId)} lastAsked={messages.findLast(m => m.role === 'user')?.text} />
      {state?.decisions.map(d => <DecisionCard key={d.id} decision={d} here />)}
      {proposals.map(p => <SaveCard key={`${p.id} ${p.digest}`} proposal={p} />)}
      {open.failure && <Notice kind="error">{name(agentId)} failed: {open.failure} Your message is kept. You can send it again.</Notice>}
      {open.error && <Notice kind="error">{open.error.message}</Notice>}
      {state?.queued.map(q => <p key={q.requestId} className={css.queued}><span className="quiet">Next:</span> {q.text}</p>)}
      <div ref={end} />
      {!state ? <Loading /> : state.readOnly ? <Notice kind="warning">{state.readOnly}</Notice> : state.lost.length > 0 ? (
        <Notice kind="warning">Hermes stopped while {name(agentId)} was working on your last message, so this chat cannot go on. Part of the work may be done; nothing was repeated. <Link to={`/chats?agent=${agentId}`}>Start a new chat</Link></Notice>
      ) : (
        <>
          {state.running && <Stop agentId={agentId} id={id} />}
          <Composer label={`Message ${name(agentId)}`} action={state.running ? 'Send after this' : 'Send'} attach={file => api.attach(agentId, id, file)} onSend={(message, requestId) => api.send(agentId, id, { requestId, ...message })} />
        </>
      )}
    </Page>
  )
}

const Said = ({ message: m, agent }: { message: Message; agent: string }) => (
  <li className={css[m.role]} data-role={m.role}>
    {m.role === 'tool' && m.tool ? <Tool tool={m.tool} /> : m.role === 'notice' ? <p className="quiet">{m.text}</p> : (
      <>
        <p className={css.who}>{m.role === 'user' ? 'You' : agent} <Time at={m.at} /></p>
        {m.role === 'user' ? <p className={css.words}>{m.text}</p> : <Markdown>{m.text}</Markdown>}
      </>
    )}
  </li>
)

function Tool({ tool, ended, running }: { tool: ToolCall; ended?: { ok: boolean; result: string } | undefined; running?: boolean }) {
  const has = tool.args && typeof tool.args === 'object' && Object.keys(tool.args).length > 0
  return (
    <details className="quiet">
      <summary>{running && !ended ? 'Using' : 'Used'} {tool.name}{tool.summary && `: ${tool.summary}`}{ended && !ended.ok && ' (failed)'}</summary>
      {has ? <Inputs value={tool.args} /> : <p>No inputs.</p>}
      {ended && ended.result && <><p>Result:</p><Exact>{ended.result}</Exact></>}
    </details>
  )
}

/** The turn being answered now, or just finished and not in the history yet. */
function Turn({ open, agent, lastAsked }: { open: OpenedConversation; agent: string; lastAsked: string | undefined }) {
  const turn = open.state?.live ?? open.finishing, running = open.state?.running ?? false
  if (!turn && !running) return null
  return (
    <>
      {open.asked && open.asked !== lastAsked && <div className={css.user}><p className={css.who}>You</p><p className={css.words}>{open.asked}</p></div>}
      <div className={css.agent} data-testid="live" aria-busy={running}>
        <p className={css.who}>{agent}</p>
        {open.thinking && <details open={!turn?.text}><summary>Thinking</summary><p className={`${css.words} quiet`}>{open.thinking}</p></details>}
        {turn?.tools.map(t => <Tool key={t.id} tool={t} ended={open.ended[t.id]} running={running} />)}
        {open.notes.map((n, i) => <p key={i} className="quiet">{n}</p>)}
        {turn?.text && <Markdown>{turn.text}</Markdown>}
        {running && <p className="quiet" role="status">{turn?.text ? 'Writing…' : 'Working…'}</p>}
      </div>
    </>
  )
}

function Stop({ agentId, id }: { agentId: string; id: string }) {
  const stop = useAction((_: null) => api.interrupt(agentId, id))
  return <Row><Button kind="danger" disabled={stop.isPending} onClick={() => stop.mutate(null)}>Stop this answer</Button>{stop.error && <Notice kind="error">{errorText(stop.error)}</Notice>}</Row>
}

function GoalOf({ id }: { id: string }) {
  const { data } = useGoal(id)
  if (!data?.total) return null
  return <><p><Link to={goalAt(id)}>{data.done} of {data.total} {data.total === 1 ? 'task' : 'tasks'} done</Link>{data.latest && <span className="quiet"> {data.latest}</span>}</p>{data.plan && <PlanCard goal={data} plan={data.plan} />}</>
}

function Header({ agentId, id, title, archived }: { agentId: string; id: string; title: string; archived: boolean }) {
  const [renaming, rename] = useState(false), [wanted, setWanted] = useState(title)
  const save = useAction((change: { title?: string; archived?: boolean }, requestId) => api.updateChat(agentId, id, { requestId, ...change }), keys.chats(agentId)), close = () => { rename(false); save.reset() }
  return (
    <>
      {save.error && !renaming && <Notice kind="error">{errorText(save.error)}</Notice>}
      <Button onClick={() => { setWanted(title); rename(true) }}>Rename</Button>
      <Button disabled={save.isPending} onClick={() => save.mutate({ archived: !archived })}>{archived ? 'Restore' : 'Archive'}</Button>
      {renaming && <FormDialog title="Rename this chat" action="Save" busy={save.isPending} disabled={!wanted.trim()} error={save.error} onClose={close} onSubmit={() => save.mutate({ title: wanted.trim() }, { onSuccess: close })}><Field label="Name" maxLength={200} value={wanted} onChange={e => setWanted(e.target.value)} /></FormDialog>}
    </>
  )
}

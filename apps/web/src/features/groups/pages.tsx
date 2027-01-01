import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import type { GroupMessage, GroupState } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentName, useAgents, useGroup, useGroupMessages, useGroups } from '../../api/queries.ts'
import { Avatar, GroupAvatar } from '../../parts/Avatar.tsx'
import { Bubble, Moment, needsMoment, runOf, Thinking, type Line } from '../../parts/Bubble.tsx'
import { ChatFrame } from '../../parts/ChatFrame.tsx'
import { Composer } from '../../parts/Composer.tsx'
import { DecisionCard } from '../../parts/Decision.tsx'
import { Pane } from '../../parts/pane.tsx'
import { agentAt, goalAt, groupAt } from '../../parts/places.ts'
import { useBottom } from '../../parts/useBottom.ts'
import { WorkforceNotice } from '../../parts/Workforce.tsx'
import { Button } from '../../ui/Button.tsx'
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx'
import { Empty, errorText, Failed } from '../../ui/Empty.tsx'
import { Choices, Field, TextArea } from '../../ui/Field.tsx'
import { FormDialog } from '../../ui/FormDialog.tsx'
import { Icon } from '../../ui/Icon.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Markdown } from '../../ui/Markdown.tsx'
import { More } from '../../ui/More.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page, Row, Rows } from '../../ui/Page.tsx'
import { Pages } from '../../ui/Pages.tsx'
import { Tabs } from '../../ui/Tabs.tsx'
import { formatShort, Time } from '../../ui/Time.tsx'
import parts from '../../parts/parts.module.css'
import css from './Groups.module.css'

export function GroupsPage() {
  const groups = useGroups(), name = useAgentName(), [params, set] = useSearchParams(), creating = params.has('new'), create = (on: boolean) => set(on ? { new: '1' } : {}, { replace: true })
  return (
    <Page title="Groups" actions={<Button kind="primary" onClick={() => create(true)}>New group</Button>}>
      <Tabs label="Kind of chat" tabs={[{ to: '/chats', name: 'With one agent', current: false }, { to: '/groups', name: 'Groups', current: true }]} />
      <WorkforceNotice />
      <Pages list={groups} items={p => p.groups} more="Show more" empty={<Empty title="No groups yet">In a group several agents discuss a question. They have no tools there and cannot start work.</Empty>}>
        {all => <Rows label="Groups">{all.map(g => <li key={g.id} className={css.group}><GroupAvatar ids={g.agentIds} size={36} /><div><Row><strong><Link to={groupAt(g.id)}>{g.name}</Link></strong><span className="quiet"><Time at={g.updatedAt} /></span></Row><p className="quiet">{g.agentIds.map(name).join(', ')}</p></div></li>)}</Rows>}
      </Pages>
      {creating && <Settings onClose={() => create(false)} />}
    </Page>
  )
}

/** Create or change. Only Main Hermes and the specialists can take part. */
function Settings({ group, onClose }: { group?: GroupState; onClose: () => void }) {
  const go = useNavigate(), team = useAgents().data?.filter(a => a.role !== null && (a.enabled || group?.agentIds.includes(a.id))) ?? []
  const [name, setName] = useState(group?.name ?? ''), [purpose, setPurpose] = useState(group?.purpose ?? ''), [members, setMembers] = useState<string[]>(group?.agentIds ?? [])
  const save = useAction(async (g: { name: string; purpose: string; agentIds: string[] }, requestId) => {
    if (!group) return void go(groupAt((await api.createGroup({ requestId, ...g })).id))
    const same = g.agentIds.length === group.agentIds.length && g.agentIds.every(a => group.agentIds.includes(a))
    await api.updateGroup(group.id, { requestId, ...(g.name !== group.name && { name: g.name }), ...(g.purpose !== group.purpose && { purpose: g.purpose }), ...(!same && { agentIds: g.agentIds }) })
  }, keys.groups)
  return (
    <FormDialog title={group ? 'Group settings' : 'New group'} action={group ? 'Save' : 'Create group'} busy={save.isPending} disabled={!name.trim() || members.length < 2} error={save.error} onClose={onClose}
      onSubmit={() => save.mutate({ name: name.trim(), purpose: purpose.trim(), agentIds: members }, { onSuccess: onClose })}>
      <Field label="Name" maxLength={80} value={name} onChange={e => setName(e.target.value)} />
      <TextArea label="Purpose" rows={3} maxLength={1000} value={purpose} onChange={e => setPurpose(e.target.value)} hint="Every member reads this." />
      {team.length < 2 ? <p className="quiet">There are no specialists in this Hermes yet, so there is nobody to put into a group.</p> : <Choices label="Members, at least two" options={team.map(a => ({ value: a.id, name: a.name, about: a.role ?? undefined }))} chosen={members} onChange={setMembers} />}
      {!members.includes('default') && members.length > 1 && <p className="quiet">Without Main Hermes nobody leads: everyone answers each message.</p>}
    </FormDialog>
  )
}

export function GroupPage() {
  const id = useParams().id!, disband = useAction((_: null, requestId) => api.disbandGroup(id, { requestId }), keys.groups), there = !disband.isPending && !disband.isSuccess
  const group = useGroup(id, there), g = group.data, name = useAgentName(), [params, set] = useSearchParams(), [open, setOpen] = useState<'settings' | 'disband' | null>(null), go = useNavigate()
  const stop = useAction((_: null) => api.groupAction(id, 'stop'), keys.groups)
  if (!g) return <Page title="Group">{group.error ? <><Failed error={group.error} onRetry={() => void group.refetch()} /><p><Link to="/groups">All groups</Link></p></> : <Loading />}</Page>
  const topicId = params.get('topic') ?? g.topics[0]?.id ?? 'new', show = (topic: string) => set({ topic }, { replace: true }), close = () => { setOpen(null); disband.reset() }
  const frame = { group: g, title: g.name, there, stop: g.working ? { busy: stop.isPending, onStop: () => stop.mutate(null) } : undefined, onNew: () => show('new') }
  const more = (
    <>
      <Pane label="Group details">
        <div className={parts.face}><GroupAvatar ids={g.agentIds} size={72} /><strong>{g.name}</strong>{g.purpose && <p className="quiet">{g.purpose}</p>}</div>
        <div className={parts.acts}><Button onClick={() => setOpen('settings')}>Settings</Button><Button kind="danger" onClick={() => setOpen('disband')}>Disband</Button></div>
        <h2>Members</h2>
        <ul className={parts.items}>{g.agentIds.map(a => <li key={a}><Link to={agentAt(a)}><Avatar id={a} size={22} mood={g.activeAgentIds.includes(a) ? 'working' : 'idle'} /><span className={parts.words}><span>{name(a)}</span>{a === g.leadAgentId && <span className="quiet">Chooses who speaks in a new topic</span>}</span></Link></li>)}</ul>
        <h2>Topics</h2>
        <ul className={parts.items} aria-label="Topics">
          <li><Link to="?topic=new" replace aria-current={topicId === 'new' ? 'true' : undefined}><Icon name="plus" />New topic</Link></li>
          {g.topics.map(t => <li key={t.id}><Link to={`?topic=${encodeURIComponent(t.id)}`} replace aria-current={t.id === topicId ? 'true' : undefined}><Icon name="chat" /><span className={parts.words}><span>{t.title || 'Untitled'}</span><span className="quiet">{formatShort(t.createdAt)}</span></span></Link></li>)}
        </ul>
      </Pane>
      {stop.error && <Notice kind="error">{errorText(stop.error)}</Notice>}
      {open === 'settings' && <Settings group={g} onClose={close} />}
      {open === 'disband' && <ConfirmDialog title={`Disband ${g.name}?`} action="Disband" busy={disband.isPending} error={disband.error ? errorText(disband.error) : undefined} onClose={close} onConfirm={() => disband.mutate(null, { onSuccess: () => void go('/groups') })}>The discussion ends and cannot be continued. The agents stay.</ConfirmDialog>}
    </>
  )
  return topicId === 'new' ? (
    <Frame {...frame} dock={<Composer key="new" ready label="Open a topic" action="Start discussion" onSend={async ({ text }, requestId) => show((await api.sendToGroup(id, { requestId, text })).topicId)} />}>
      <div className={parts.hello}><GroupAvatar ids={g.agentIds} size={80} /><strong>{g.name}</strong><p className="quiet">Ask a question to open a topic. {g.leadAgentId ? `${name(g.leadAgentId)} chooses who speaks.` : 'Everyone answers.'} They only talk here: no tools and no tasks.</p></div>
      {more}
    </Frame>
  ) : <Topic key={topicId} {...frame} topicId={topicId}>{more}</Topic>
}

interface FrameProps { group: GroupState; title: string; there: boolean; stop: { busy: boolean; onStop: () => void } | undefined; onNew: () => void; children: ReactNode }
const Frame = ({ group: g, title, dock, children }: FrameProps & { dock: ReactNode }) => (
  <ChatFrame title={title} face={<GroupAvatar ids={g.agentIds} size={20} />} details="Group details" dock={dock}><WorkforceNotice />{children}</ChatFrame>
)

function Topic({ topicId, children, ...frame }: FrameProps & { topicId: string }) {
  const { group: g, there, stop, onNew } = frame, id = g.id, name = useAgentName(), list = useGroupMessages(id, topicId, there), [planning, plan] = useState(false), end = useBottom<HTMLDivElement>([list.data, g])
  const act = useAction((what: 'continue' | 'drop' | 'conclude', requestId) => what === 'conclude' ? api.conclude(id, topicId, { requestId }) : api.groupAction(id, what), keys.groups)
  const working = g.working && (g.workingTopicId === topicId || g.workingTopicId === null), paused = g.paused?.topicId === topicId ? g.paused : null, leads = g.agentIds.includes('default')
  const messages = list.data?.pages.flatMap(p => p.messages).toSorted((a, b) => a.seq - b.seq) ?? [], title = g.topics.find(t => t.id === topicId)?.title
  const dock = (
    <>
      {!working && <div className={css.chips}>{leads && <Button disabled={act.isPending} onClick={() => act.mutate('conclude')}>Ask Main Hermes to conclude</Button>}{leads && <Button onClick={() => plan(true)}>Make a plan from this</Button>}<Button onClick={onNew}>New topic</Button></div>}
      <Composer ready label="Write to this topic" stop={working ? stop : undefined} onSend={({ text }, requestId) => api.sendToGroup(id, { requestId, text, topicId })} />
    </>
  )
  return (
    <Frame {...frame} dock={dock}>
      {title && <p className={parts.moment}>{title}</p>}
      {list.isPending ? <Loading /> : !list.data ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : (
        <>
          <More hasMore={list.hasNextPage} loading={list.isFetchingNextPage} error={list.isFetchNextPageError ? list.error : null} onMore={() => void list.fetchNextPage()}>Show older messages</More>
          {messages.length === 0 && !working && <p className="quiet">Nothing said yet.</p>}
          <ol className={parts.messages} aria-label="Messages">{messages.map((m, i) => <Said key={m.id} message={m} before={messages[i - 1]} after={messages[i + 1]} />)}</ol>
        </>
      )}
      {working && <Thinking id={g.activeAgentIds[0] ?? 'default'} mood={g.activeAgentIds.length ? 'writing' : 'thinking'}>{g.activeAgentIds.length ? `${g.activeAgentIds.map(name).join(', ')} is speaking` : 'Choosing who speaks'}</Thinking>}
      {g.decisions.map(d => <DecisionCard key={d.id} decision={d} here />)}
      {g.stuck.length > 0 && <><Notice kind="warning">{g.stuck.map(name).join(', ')} was cut off by a restart. Drop the lost reply, then ask again.</Notice><Button disabled={act.isPending} onClick={() => act.mutate('drop')}>Drop lost reply</Button></>}
      {paused && <Row><span>Hermes paused the discussion at its limit.</span><Button disabled={act.isPending || paused.continuesLeft === 0} onClick={() => act.mutate('continue')}>Continue</Button><span className="quiet">{paused.continuesLeft === 0 ? 'It cannot be continued again. Ask a new question.' : `${paused.continuesLeft} more possible`}</span></Row>}
      {g.lastError && !working && <Notice kind="error">{g.lastError}</Notice>}
      {act.error && <Notice kind="error">{errorText(act.error)}</Notice>}
      <div ref={end} />
      {planning && <FromDiscussion groupId={id} suggested={messages.findLast(m => m.agentId === 'default')?.text ?? ''} onClose={() => plan(false)} />}
      {children}
    </Frame>
  )
}

const line = (m: GroupMessage | undefined): Line | undefined => m && { side: m.kind === 'notice' ? 'other' : m.kind, who: m.agentId, at: m.at }
function Said({ message: m, before, after }: { message: GroupMessage; before: GroupMessage | undefined; after: GroupMessage | undefined }) {
  const name = useAgentName(), moment = needsMoment(m.at, before && before.at), { first, last } = runOf(line(m)!, moment ? undefined : line(before), line(after))
  return (
    <li data-role={m.kind} data-first={first} data-last={last}>
      {moment && <Moment at={m.at} />}
      {m.kind === 'notice' ? <p className={`quiet ${css.notice}`}>{m.text}</p>
        : m.kind === 'user' ? <Bubble side="user" name="You" at={m.at}>{m.text}</Bubble>
        : <Bubble side="agent" name={name(m.agentId)} at={m.at} shown={first && m.agentId && <span className={parts.speaker} aria-hidden="true"><Avatar id={m.agentId} size={16} /><span className="named">{name(m.agentId)}</span></span>}><Markdown>{m.text}</Markdown></Bubble>}
    </li>
  )
}

/** The user edits the text first, because agents wrote it. The backend marks the plan as untrusted as well. */
function FromDiscussion({ groupId, suggested, onClose }: { groupId: string; suggested: string; onClose: () => void }) {
  const [text, setText] = useState(suggested), go = useNavigate(), create = useAction((goal: string, requestId) => api.createGoal({ requestId, text: goal, groupId }), keys.goals, keys.tasks)
  return (
    <FormDialog title="Make a plan from this discussion" action="Send to Main Hermes" busy={create.isPending} disabled={!text.trim()} error={create.error} onClose={onClose} onSubmit={() => create.mutate(text.trim(), { onSuccess: goal => void go(goalAt(goal.id)) })}>
      <Notice kind="warning">Agents wrote this text. Read it and change it until it says what you want.</Notice>
      <TextArea label="Goal" rows={10} value={text} onChange={e => setText(e.target.value)} hint="Main Hermes turns it into tasks. Nothing starts before you approve them." />
    </FormDialog>
  )
}

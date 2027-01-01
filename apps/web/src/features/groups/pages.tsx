import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import type { GroupMessage, GroupState } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentName, useAgents, useGroup, useGroupMessages, useGroups } from '../../api/queries.ts'
import { Composer } from '../../parts/Composer.tsx'
import { DecisionCard } from '../../parts/Decision.tsx'
import { goalAt, groupAt } from '../../parts/places.ts'
import { useBottom } from '../../parts/useBottom.ts'
import { WorkforceNotice } from '../../parts/Workforce.tsx'
import { Badge } from '../../ui/Badge.tsx'
import { Button } from '../../ui/Button.tsx'
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx'
import { Empty, errorText, Failed } from '../../ui/Empty.tsx'
import { Choices, Field, Select, TextArea } from '../../ui/Field.tsx'
import { FormDialog } from '../../ui/FormDialog.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Markdown } from '../../ui/Markdown.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page, Row, Rows, Section } from '../../ui/Page.tsx'
import { Pages } from '../../ui/Pages.tsx'
import { Tabs } from '../../ui/Tabs.tsx'
import { Time } from '../../ui/Time.tsx'

export function GroupsPage() {
  const groups = useGroups(), name = useAgentName(), [creating, create] = useState(false)
  return (
    <Page title="Groups" actions={<Button kind="primary" onClick={() => create(true)}>New group</Button>}>
      <Tabs label="Kind of chat" tabs={[{ to: '/chats', name: 'With one agent', current: false }, { to: '/groups', name: 'Groups', current: true }]} />
      <WorkforceNotice />
      <Pages list={groups} items={p => p.groups} more="Show more" empty={<Empty title="No groups yet">In a group several agents discuss a question. They have no tools there and cannot start work.</Empty>}>
        {all => <Rows label="Groups">{all.map(g => <li key={g.id}><Row><strong><Link to={groupAt(g.id)}>{g.name}</Link></strong><span className="quiet"><Time at={g.updatedAt} /></span></Row><p className="quiet">{g.agentIds.map(name).join(', ')}</p></li>)}</Rows>}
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
  const topicId = params.get('topic') ?? g.topics[0]?.id ?? '', show = (topic: string) => set({ topic }, { replace: true }), close = () => { setOpen(null); disband.reset() }
  return (
    <Page title={g.name} actions={<>{g.working && <Button kind="danger" disabled={stop.isPending} onClick={() => stop.mutate(null)}>Stop discussion</Button>}<Button onClick={() => setOpen('settings')}>Settings</Button><Button kind="danger" onClick={() => setOpen('disband')}>Disband</Button></>}>
      <p className="quiet">{g.agentIds.map(name).join(', ')}. {g.leadAgentId ? `${name(g.leadAgentId)} chooses who speaks in a new topic.` : 'Everyone answers.'} They only talk here: no tools and no tasks.</p>
      {g.purpose && <p>{g.purpose}</p>}
      <WorkforceNotice />
      {stop.error && <Notice kind="error">{errorText(stop.error)}</Notice>}
      <Section title="Topics" actions={<Button aria-pressed={topicId === 'new'} onClick={() => show('new')}>New topic</Button>}>
        {g.topics.length > 0 && <Select label="Topic" quiet value={topicId} onChange={e => show(e.target.value)} options={[...(topicId === 'new' ? [{ value: 'new', name: 'New topic' }] : []), ...g.topics.map(t => ({ value: t.id, name: t.title || 'Untitled' }))]} />}
        {topicId && topicId !== 'new' ? <Topic key={topicId} group={g} topicId={topicId} there={there} /> : <><p className="quiet">Ask a question to open a topic.</p><Composer key="new" label="Open a topic" action="Start discussion" onSend={async ({ text }, requestId) => show((await api.sendToGroup(id, { requestId, text })).topicId)} /></>}
      </Section>
      {open === 'settings' && <Settings group={g} onClose={close} />}
      {open === 'disband' && <ConfirmDialog title={`Disband ${g.name}?`} action="Disband" busy={disband.isPending} error={disband.error ? errorText(disband.error) : undefined} onClose={close} onConfirm={() => disband.mutate(null, { onSuccess: () => void go('/groups') })}>The discussion ends and cannot be continued. The agents stay.</ConfirmDialog>}
    </Page>
  )
}

function Topic({ group: g, topicId, there }: { group: GroupState; topicId: string; there: boolean }) {
  const id = g.id, name = useAgentName(), list = useGroupMessages(id, topicId, there), [planning, plan] = useState(false), end = useBottom<HTMLDivElement>([list.data, g])
  const act = useAction((what: 'continue' | 'drop' | 'conclude', requestId) => what === 'conclude' ? api.conclude(id, topicId, { requestId }) : api.groupAction(id, what), keys.groups)
  const working = g.working && (g.workingTopicId === topicId || g.workingTopicId === null), paused = g.paused?.topicId === topicId ? g.paused : null, leads = g.agentIds.includes('default')
  return (
    <>
      <Pages list={list} items={p => p.messages} more="Show older messages" empty={<p className="quiet">Nothing said yet.</p>}>{all => <ol className="plain" aria-label="Messages">{all.toSorted((a, b) => a.seq - b.seq).map(m => <Said key={m.id} message={m} />)}</ol>}</Pages>
      {working && <p role="status"><Badge kind="busy">{g.activeAgentIds.length ? `${g.activeAgentIds.map(name).join(', ')} is speaking` : 'Choosing who speaks'}</Badge></p>}
      {g.decisions.map(d => <DecisionCard key={d.id} decision={d} here />)}
      {g.stuck.length > 0 && <><Notice kind="warning">{g.stuck.map(name).join(', ')} was cut off by a restart. Drop the lost reply, then ask again.</Notice><Button disabled={act.isPending} onClick={() => act.mutate('drop')}>Drop lost reply</Button></>}
      {paused && <Row><span>Hermes paused the discussion at its limit.</span><Button disabled={act.isPending || paused.continuesLeft === 0} onClick={() => act.mutate('continue')}>Continue</Button><span className="quiet">{paused.continuesLeft === 0 ? 'It cannot be continued again. Ask a new question.' : `${paused.continuesLeft} more possible`}</span></Row>}
      {g.lastError && !working && <Notice kind="error">{g.lastError}</Notice>}
      {act.error && <Notice kind="error">{errorText(act.error)}</Notice>}
      {!working && <Row>{leads && <Button disabled={act.isPending} onClick={() => act.mutate('conclude')}>Ask Main Hermes to conclude</Button>}{leads && <Button onClick={() => plan(true)}>Make a plan from this</Button>}</Row>}
      <div ref={end} />
      <Composer label="Write to this topic" onSend={({ text }, requestId) => api.sendToGroup(id, { requestId, text, topicId })} />
      {planning && <FromDiscussion groupId={id} suggested={list.data?.pages.flatMap(p => p.messages).toSorted((a, b) => b.seq - a.seq).find(m => m.agentId === 'default')?.text ?? ''} onClose={() => plan(false)} />}
    </>
  )
}

const Said = ({ message: m }: { message: GroupMessage }) => {
  const name = useAgentName()
  if (m.kind === 'notice') return <li><p className="quiet">{m.text} <Time at={m.at} /></p></li>
  return <li><p className="quiet"><strong>{m.kind === 'user' ? 'You' : name(m.agentId)}</strong> <Time at={m.at} /></p>{m.kind === 'user' ? <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text}</p> : <Markdown>{m.text}</Markdown>}</li>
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

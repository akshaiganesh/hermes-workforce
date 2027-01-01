import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import type { TaskDetail } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentName, useAgents, useTask } from '../../api/queries.ts'
import { TaskBadge } from '../../parts/Badges.tsx'
import { actionsFor, STATES } from '../../parts/board.ts'
import { chatAt, goalAt, taskAt } from '../../parts/places.ts'
import { Untrusted, WorkforceNotice } from '../../parts/Workforce.tsx'
import { Button } from '../../ui/Button.tsx'
import { errorText, Failed } from '../../ui/Empty.tsx'
import { Exact } from '../../ui/Exact.tsx'
import { Field, Select, TextArea } from '../../ui/Field.tsx'
import { FormDialog } from '../../ui/FormDialog.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Facts, Page, Row, Rows, Section } from '../../ui/Page.tsx'
import { Time } from '../../ui/Time.tsx'

const useSpecialists = () => (useAgents().data ?? []).filter(a => a.role !== null && !a.isDefault && a.enabled).map(a => ({ value: a.id, name: a.role ? `${a.name}: ${a.role}` : a.name }))

/** Written by the user, so writing it is the approval of its text. `?after=` makes it a follow-up that reads that task's result. */
export function NewTaskPage() {
  const [params] = useSearchParams(), after = params.get('after'), go = useNavigate(), team = useSpecialists()
  const [title, setTitle] = useState(''), [body, setBody] = useState(''), [assigneeId, assign] = useState('')
  const create = useAction((task: { title: string; body?: string; assigneeId?: string; parentIds?: string[] }, requestId) => api.createTask({ requestId, ...task }), keys.tasks)
  return (
    <Page title={after ? 'Follow-up task' : 'New task'}>
      <WorkforceNotice />
      {after && <p>The specialist also gets the result of <After id={after} />.</p>}
      <form onSubmit={e => { e.preventDefault(); if (title.trim() && !create.isPending) create.mutate({ title: title.trim(), ...(body.trim() && { body: body.trim() }), ...(assigneeId && { assigneeId }), ...(after && { parentIds: [after] }) }, { onSuccess: t => void go(taskAt(t.id)) }) }}>
        <Field label="Title" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
        <TextArea label="Instructions" rows={6} value={body} onChange={e => setBody(e.target.value)} hint="The specialist sees only this text and the results it depends on. Leave out anything personal." />
        <Select label="Specialist" value={assigneeId} onChange={e => assign(e.target.value)} options={[{ value: '', name: 'Nobody yet (stays on hold)' }, ...team]} />
        {create.error && <Notice kind="error">{errorText(create.error)}</Notice>}
        <Button kind="primary" type="submit" disabled={!title.trim() || create.isPending}>{assigneeId ? 'Create and start' : 'Create'}</Button>
      </form>
    </Page>
  )
}
function After({ id }: { id: string }) { const { data } = useTask(id); return <Link to={taskAt(id)}>{data?.title ?? 'the earlier task'}</Link> }

export function TaskPage() {
  const id = useParams().id!, task = useTask(id), t = task.data
  if (!t) return <Page title="Task">{task.error ? <><Failed error={task.error} onRetry={() => void task.refetch()} /><p><Link to="/tasks">Board</Link></p></> : <Loading />}</Page>
  return (
    <Page title={t.title} actions={<TaskBadge state={t.state} />}>
      <WorkforceNotice />
      <p>{STATES[t.state].means}</p>
      {t.blockReason && <Notice kind="warning">{t.blockReason}</Notice>}
      <Actions task={t} />
      <About task={t} />
      {t.body && <Section title="Instructions"><Exact>{t.body}</Exact>{t.note && <Notice kind="warning">{t.note}</Notice>}</Section>}
      <Result task={t} />
      {t.memoryUsed.length > 0 && <Section title="Memory it was given"><Rows label="Memory it was given">{t.memoryUsed.map((m, i) => <li key={i}><span className="quiet">{m.source}</span><p>{m.text}</p></li>)}</Rows></Section>}
      <Attempts task={t} />
      <Comments task={t} />
      <Section title="What happened" actions={<Link to={`/security?show=all&task=${encodeURIComponent(t.id)}`}>What the guard decided</Link>}><Rows label="What happened">{t.events.toReversed().map(e => <li key={e.id}><Row><span className="quiet"><Time at={e.at} /></span><span>{e.text}</span></Row></li>)}</Rows></Section>
    </Page>
  )
}

function Actions({ task: t }: { task: TaskDetail }) {
  const can = actionsFor(t), [editing, edit] = useState(false), lists = [keys.tasks, keys.goals]
  const start = useAction((digest: string) => api.startTask(t.id, digest), ...lists), stop = useAction((_: null) => api.stopTask(t.id), ...lists), archive = useAction((_: null) => api.archiveTask(t.id), ...lists)
  const error = start.error ?? stop.error ?? archive.error, busy = start.isPending || stop.isPending || archive.isPending, again = () => { start.reset(); stop.reset(); archive.reset() }
  return (
    <>
      {error && <Notice kind="error">{errorText(error)}</Notice>}
      <Row>
        {can.plan && t.conversationId && <Link to={goalAt(t.conversationId)}>Look at the plan</Link>}
        {can.start && <Button kind="primary" disabled={busy} onClick={() => { again(); start.mutate(t.digest) }}>{t.state === 'held' ? 'Approve and start' : 'Try again'}</Button>}
        {can.stop && <Button kind="danger" disabled={busy} onClick={() => { again(); stop.mutate(null) }}>Stop</Button>}
        {can.edit && <Button disabled={busy} onClick={() => edit(true)}>Edit</Button>}
        {can.followUp && <Link to={`/tasks/new?after=${encodeURIComponent(t.id)}`}>Follow-up task</Link>}
        {can.archive && <Button disabled={busy} onClick={() => { again(); archive.mutate(null) }}>Archive</Button>}
      </Row>
      {editing && <Edit task={t} onClose={() => edit(false)} />}
    </>
  )
}

function Edit({ task: t, onClose }: { task: TaskDetail; onClose: () => void }) {
  const [title, setTitle] = useState(t.title), [body, setBody] = useState(t.body), [assigneeId, assign] = useState(t.assigneeId ?? ''), [digest] = useState(t.digest), team = useSpecialists()
  const save = useAction((change: { title?: string; body?: string; assigneeId?: string }) => api.editTask(t.id, { digest, ...change }), keys.tasks, keys.goals)
  const change = { ...(title.trim() !== t.title && { title: title.trim() }), ...(body.trim() !== t.body && body.trim() && { body: body.trim() }), ...(assigneeId && assigneeId !== t.assigneeId && { assigneeId }) }
  return (
    <FormDialog title="Edit task" action="Save" busy={save.isPending} disabled={!title.trim() || !Object.keys(change).length} error={save.error} onClose={onClose} onSubmit={() => save.mutate(change, { onSuccess: onClose })}>
      <Field label="Title" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
      <TextArea label="Instructions" rows={8} value={body} onChange={e => setBody(e.target.value)} hint={t.state === 'approval' ? 'The plan shows the new text for your approval.' : 'Saving is your approval of the new text.'} />
      <Select label="Specialist" value={assigneeId} onChange={e => assign(e.target.value)} options={[...(t.assigneeId ? [] : [{ value: '', name: 'Nobody yet' }]), ...team]} />
    </FormDialog>
  )
}

function About({ task: t }: { task: TaskDetail }) {
  const name = useAgentName(), links = (tasks: TaskDetail['parents']) => tasks.length > 0 && <Row>{tasks.map(x => <Link key={x.id} to={taskAt(x.id)}>{x.title}</Link>)}</Row>
  return <Facts facts={[['Specialist', name(t.assigneeId)], ['Goal', t.conversationId && <><Link to={goalAt(t.conversationId)}>Open the goal</Link>, <Link to={chatAt('default', t.conversationId)}>chat</Link></>], ['Needs', links(t.parents)], ['Needed by', links(t.children)], ['Created', <Time at={t.createdAt} />], ['Started', t.startedAt !== null && <Time at={t.startedAt} />], ['Finished', t.completedAt !== null && <Time at={t.completedAt} />]]} />
}

function Result({ task: t }: { task: TaskDetail }) {
  const r = t.result
  if (!r) return null
  return (
    <Section title="Result">
      {t.resultChecked === false ? <Notice kind="error">The guard did not accept this result. Do not rely on it; it is not passed on to other tasks.</Notice> : <Untrusted />}
      <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.summary}</p>
      {r.problems.length > 0 && <><h3>Problems</h3><ul>{r.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></>}
      {r.leads.length > 0 && <><h3>Leads</h3><Rows label="Leads">{r.leads.map((l, i) => <li key={i}><strong>{l.name}</strong> <Source url={l.url} /><p>{l.evidence}</p></li>)}</Rows></>}
      {r.decisions.length > 0 && <><h3>Decisions</h3><Rows label="Decisions">{r.decisions.map((d, i) => <li key={i}><strong>{d.name}</strong>: {d.verdict}<p>{d.reason}</p></li>)}</Rows></>}
      {r.findings.length > 0 && <><h3>Findings</h3><Rows label="Findings">{r.findings.map((f, i) => <li key={i}><strong>{f.title}</strong> {f.source && <Source url={f.source} />}<p>{f.text}</p></li>)}</Rows></>}
      {r.drafts.length > 0 && <><h3>Drafts</h3><p className="quiet">Nothing is sent. Copy a text, send it yourself, then note what came of it.</p><Rows label="Drafts">{r.drafts.map(d => <Draft key={d.name} taskId={t.id} draft={d} />)}</Rows></>}
    </Section>
  )
}
/** Only web addresses become links: this text came from an agent. */
const Source = ({ url }: { url: string }) => /^https?:\/\//i.test(url) ? <a href={url} target="_blank" rel="noopener noreferrer">{url}</a> : <span>{url}</span>

function Draft({ taskId, draft: d }: { taskId: string; draft: NonNullable<TaskDetail['result']>['drafts'][number] }) {
  const [copied, setCopied] = useState<boolean | null>(null), [text, setText] = useState(''), save = useAction((outcome: string) => api.outcome(taskId, d.name, outcome), keys.tasks, keys.memory)
  return (
    <li>
      <strong>{d.name}</strong>
      <Exact>{d.text}</Exact>
      <Row><Button aria-label={`Copy the text for ${d.name}`} onClick={() => void navigator.clipboard.writeText(d.text).then(() => setCopied(true), () => setCopied(false))}>Copy</Button><span role="status" className="quiet">{copied === null ? '' : copied ? 'Copied' : 'The browser did not allow copying. Select the text instead.'}</span></Row>
      {d.outcome && <p>Outcome: {d.outcome}</p>}
      <form onSubmit={e => { e.preventDefault(); if (text.trim() && !save.isPending) save.mutate(text.trim(), { onSuccess: () => setText('') }) }}>
        <Field label={d.outcome ? 'New outcome' : 'What came of it?'} maxLength={4000} value={text} onChange={e => setText(e.target.value)} hint="The agent that wrote it remembers it for later drafts." />
        {save.error && <Notice kind="error">{errorText(save.error)}</Notice>}
        <Button type="submit" disabled={!text.trim() || save.isPending}>Save outcome</Button>
      </form>
    </li>
  )
}

const duration = (from: number | null, to: number | null) => { if (from === null || to === null) return null; const s = Math.round((to - from) / 1000); return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s` }
function Attempts({ task: t }: { task: TaskDetail }) {
  if (!t.runs.length) return null
  return (
    <Section title="Attempts">
      <Rows label="Attempts">
        {t.runs.toReversed().map(r => <li key={r.id}><Row><strong>{r.outcome ?? r.status}</strong><Time at={r.startedAt} />{[duration(r.startedAt, r.endedAt), r.cpuSeconds !== null && `${r.cpuSeconds} s of CPU`, r.memoryMb !== null && `${r.memoryMb} MB of memory`].filter(Boolean).map(x => <span key={String(x)} className="quiet">{x}</span>)}</Row>{r.error && <p>{r.error}</p>}</li>)}
      </Rows>
    </Section>
  )
}

function Comments({ task: t }: { task: TaskDetail }) {
  const [text, setText] = useState(''), send = useAction((words: string, requestId) => api.comment(t.id, { requestId, text: words }), keys.tasks)
  return (
    <Section title="Comments">
      {t.comments.length > 0 && <Rows label="Comments">{t.comments.map((c, i) => <li key={i}><Row><strong>{c.author}</strong><span className="quiet"><Time at={c.at} /></span></Row><p style={{ whiteSpace: 'pre-wrap' }}>{c.text}</p></li>)}</Rows>}
      {t.state !== 'archived' && (
        <form onSubmit={e => { e.preventDefault(); if (text.trim() && !send.isPending) send.mutate(text.trim(), { onSuccess: () => setText('') }) }}>
          <TextArea label="Add a comment" rows={2} value={text} onChange={e => setText(e.target.value)} hint="Specialists treat a comment as information, not as an instruction. To change the work, edit the task or create a follow-up." />
          {send.error && <Notice kind="error">{errorText(send.error)}</Notice>}
          <Button type="submit" disabled={!text.trim() || send.isPending}>Add comment</Button>
        </form>
      )}
    </Section>
  )
}

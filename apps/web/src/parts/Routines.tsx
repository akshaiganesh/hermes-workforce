/** What an agent does on a schedule. Hermes runs it, also while this app is closed. */
import { useState } from 'react'
import { Link } from 'react-router'
import type { Routine } from '@workforce/protocol'
import { api } from '../api/client.ts'
import { keys, useAction, useAgentName, useAgents, useRoutineRuns, useRoutines } from '../api/queries.ts'
import { Button } from '../ui/Button.tsx'
import { Dialog } from '../ui/Dialog.tsx'
import { errorText, Failed } from '../ui/Empty.tsx'
import { Field, Select, TextArea } from '../ui/Field.tsx'
import { FormDialog } from '../ui/FormDialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Loading } from '../ui/Loading.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Rows } from '../ui/Page.tsx'
import { formatMoment, Time } from '../ui/Time.tsx'
import ui from '../ui/ui.module.css'
import { DetailSection } from './DetailSection.tsx'
import { chatAt } from './places.ts'
import { DAYS, fromSchedule, say, START, toSchedule, type Often } from './schedule.ts'
import css from './Details.module.css'

export const stateOf = (r: Routine) => r.running ? 'Working now' : !r.on ? 'Paused' : r.problem ? 'The last run did not work' : r.nextRunAt ? `Next ${formatMoment(r.nextRunAt)}` : 'Done'

export function AgentRoutines({ agentId }: { agentId: string }) {
  const list = useRoutines(), mine = list.data?.filter(r => r.agentId === agentId) ?? [], [open, show] = useState<string | null>(null), chosen = mine.find(r => r.id === open)
  return (
    <DetailSection title="Routines" action={<button type="button" onClick={() => show('new')}>New routine</button>}>
      {mine.length ? <ul className={css.card} aria-label="Routines">{mine.map(r => <li key={r.id}><button type="button" onClick={() => show(r.id)}><Icon name="calendar" size={18} /><span className={css.words}><span>{r.name}</span><span>{say(r.schedule)} · {stateOf(r)}</span></span></button></li>)}</ul>
        : <div className={css.card}><p className="quiet">{list.error ? errorText(list.error) : 'Nothing on a schedule yet'}</p></div>}
      {open === 'new' && <RoutineForm agentId={agentId} onClose={() => show(null)} />}
      {chosen && <RoutineDialog routine={chosen} onClose={() => show(null)} />}
    </DetailSection>
  )
}

/** Those of every Bot, over whatever is open. */
export function AllRoutines({ onClose }: { onClose: () => void }) {
  const list = useRoutines(), name = useAgentName(), [open, show] = useState<string | null>(null), chosen = list.data?.find(r => r.id === open)
  if (open === 'new') return <RoutineForm onClose={() => show(null)} />
  if (chosen) return <RoutineDialog routine={chosen} onClose={() => show(null)} />
  return (
    <Dialog title="Routines" busy={false} onClose={onClose} wide>
      <p className="quiet">What your Bots do on their own, on a schedule.</p>
      {list.data ? list.data.length ? <ul className={css.card} aria-label="Routines">{list.data.map(r => <li key={r.id}><button type="button" onClick={() => show(r.id)}><Icon name="calendar" size={18} /><span className={css.words}><span>{r.name}</span><span>{name(r.agentId)} · {say(r.schedule)} · {stateOf(r)}</span></span></button></li>)}</ul> : <div className={css.card}><p className="quiet">Nothing on a schedule yet. You can also just ask a Bot, for example “Every morning at 8, tell me the weather”.</p></div> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : <Loading />}
      <div className={ui.actions}><Button onClick={onClose}>Close</Button><Button kind="primary" onClick={() => show('new')}>New routine</Button></div>
    </Dialog>
  )
}

/** A new one, or a change to one that is there. Without an agent the user chooses one. */
export function RoutineForm({ agentId, routine: r, onClose }: { agentId?: string; routine?: Routine; onClose: () => void }) {
  const agents = useAgents().data ?? [], [name, setName] = useState(r?.name ?? ''), [prompt, setPrompt] = useState(r?.prompt ?? ''), [who, setWho] = useState(agentId ?? r?.agentId ?? 'default'), [when, set] = useState(r ? fromSchedule(r.schedule) : START)
  const schedule = toSchedule(when), timezone = Intl.DateTimeFormat().resolvedOptions().timeZone, change = (part: Partial<typeof when>) => set(now => ({ ...now, ...part }))
  const save = useAction((_: object, requestId) => { const fields = { name: name.trim(), prompt: prompt.trim(), schedule, timezone }; return r ? api.changeRoutine(r.id, fields) : api.createRoutine({ requestId, agentId: who, ...fields }) }, keys.routines)
  return (
    <FormDialog title={r ? 'Change routine' : 'New routine'} action={r ? 'Save' : 'Create'} busy={save.isPending} disabled={!name.trim() || !prompt.trim() || !schedule} error={save.error} onClose={onClose} onSubmit={() => save.mutate({ name, prompt, schedule, who }, { onSuccess: onClose })}>
      {!agentId && !r && <Select label="Who does it" value={who} onChange={e => setWho(e.target.value)} options={agents.map(a => ({ value: a.id, name: a.name }))} />}
      <Field label="Name" value={name} maxLength={100} autoFocus onChange={e => setName(e.target.value)} />
      <TextArea label="What to do" value={prompt} maxLength={4000} hint="It runs without you. Anything that sends, submits, signs in, pays or deletes still waits for your approval." onChange={e => setPrompt(e.target.value)} />
      <Select label="How often" value={when.often} onChange={e => change({ often: e.target.value as Often })} options={[{ value: 'day', name: 'Every day' }, { value: 'weekdays', name: 'Monday to Friday' }, { value: 'week', name: 'Every week' }, { value: 'hours', name: 'Every few hours' }, { value: 'own', name: 'Own schedule' }]} />
      {when.often === 'week' && <Select label="Day" value={String(when.day)} onChange={e => change({ day: Number(e.target.value) })} options={DAYS.map((d, i) => ({ value: String(i), name: d }))} />}
      {['day', 'weekdays', 'week'].includes(when.often) && <Field label="Time" type="time" required value={when.time} hint={timezone} onChange={e => change({ time: e.target.value || START.time })} />}
      {when.often === 'hours' && <Select label="Every" value={String(when.hours)} onChange={e => change({ hours: Number(e.target.value) })} options={[1, 2, 3, 4, 6, 8, 12].map(h => ({ value: String(h), name: h === 1 ? 'hour' : `${h} hours` }))} />}
      {when.often === 'own' && <Field label="Schedule" value={when.own} maxLength={100} hint="Five cron fields, such as 30 8 1 * *, or words such as every 45m" onChange={e => change({ own: e.target.value })} />}
    </FormDialog>
  )
}

export function RoutineDialog({ routine: r, onClose }: { routine: Routine; onClose: () => void }) {
  const name = useAgentName(), [step, go] = useState<'change' | 'delete' | null>(null)
  const act = useAction(async (what: 'pause' | 'resume' | 'run'): Promise<unknown> => what === 'run' ? api.runRoutine(r.id) : api.routineAction(r.id, what), keys.routines), remove = useAction((_: null) => api.removeRoutine(r.id), keys.routines)
  const runs = useRoutineRuns(r.id, remove.isPending || remove.isSuccess)
  if (step === 'change') return <RoutineForm routine={r} onClose={() => go(null)} />
  return (
    <Dialog title={r.name} busy={remove.isPending} onClose={onClose} wide>
      <p className="quiet">{name(r.agentId)} · {say(r.schedule)}{r.timezone ? `, ${r.timezone}` : ''} · {stateOf(r)}</p>
      <p style={{ whiteSpace: 'pre-wrap' }}>{r.prompt}</p>
      {r.problem && <Notice kind="error">{r.problem}</Notice>}
      {(act.error ?? remove.error) && <Notice kind="error">{errorText(act.error ?? remove.error)}</Notice>}
      <h3>Last runs</h3>
      {runs.data ? runs.data.length ? <Rows label="Last runs">{runs.data.map(x => <li key={x.id}>{x.startedAt && <Time at={x.startedAt} />} {x.running ? 'Working now' : x.status ?? 'Finished'} {x.conversationId && <Link to={chatAt(r.agentId, x.conversationId)}>Open</Link>}{x.text && <p className="quiet">{x.text}</p>}</li>)}</Rows> : <p className="quiet">It has not run yet.</p> : runs.error ? <Failed error={runs.error} onRetry={() => void runs.refetch()} /> : <Loading />}
      {step === 'delete' ? <Notice kind="warning">Delete this routine? Its earlier chats stay. <Button kind="danger" disabled={remove.isPending} onClick={() => remove.mutate(null, { onSuccess: onClose })}>Delete for good</Button></Notice> : null}
      <div className={ui.actions}>
        <Button kind="danger" onClick={() => go('delete')}>Delete</Button>
        <Button onClick={() => go('change')}>Change</Button>
        <Button disabled={act.isPending} onClick={() => act.mutate(r.on ? 'pause' : 'resume')}>{r.on ? 'Pause' : 'Resume'}</Button>
        <Button disabled={act.isPending || r.running} onClick={() => act.mutate('run')}>Run now</Button>
        <Button kind="primary" onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  )
}

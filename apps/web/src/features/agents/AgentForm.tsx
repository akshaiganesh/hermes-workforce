import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { AgentChange, AgentOptions, AgentSetup } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentOptions, useSetup } from '../../api/queries.ts'
import { agentAt, draftAt } from '../../parts/places.ts'
import { Button } from '../../ui/Button.tsx'
import { errorText, Failed } from '../../ui/Empty.tsx'
import { Choices, Field, Select, TextArea } from '../../ui/Field.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page, Row, Section } from '../../ui/Page.tsx'

type Permission = AgentOptions['permissions'][number]['key']
interface Draft { name: string; role: string; instructions: string; model: string; may: Permission[]; result: NonNullable<AgentSetup['result']>; maxSteps: string; enabled: boolean }
const EMPTY: Draft = { name: '', role: '', instructions: '', model: '', may: ['todo', 'memory'], result: 'findings', maxSteps: '20', enabled: true }
const draftOf = (s: AgentSetup): Draft => ({ name: s.name, role: s.role, instructions: s.instructions ?? '', model: s.model ?? '', may: (['web', 'todo', 'memory'] as const).filter(k => s[k]), result: s.result ?? 'findings', maxSteps: String(s.maxSteps ?? 20), enabled: s.enabled })
const valuesOf = (d: Draft) => ({ name: d.name.trim(), role: d.role.trim(), instructions: d.instructions.trim(), web: d.may.includes('web'), todo: d.may.includes('todo'), memory: d.may.includes('memory'), result: d.result, maxSteps: Number(d.maxSteps) })

export function NewAgentPage() {
  const options = useAgentOptions(), go = useNavigate()
  const create = useAction((d: Draft, requestId) => api.createAgent({ ...valuesOf(d), model: d.model || null, enabled: d.enabled, requestId }), keys.agents, keys.memory)
  return (
    <Page title="New Bot">
      <p>A specialist for Main Hermes's team. Main Hermes stays in charge: it gives the agent work, and you approve each plan.</p>
      {options.isPending ? <Loading /> : !options.data ? <Failed error={options.error} onRetry={() => void options.refetch()} /> : (
        <>
          {!options.data.canCreate && <Notice kind="warning">No agent can be created right now. {options.data.why}</Notice>}
          <AgentForm options={options.data} start={EMPTY} action="Create Bot" busy={create.isPending} blocked={!options.data.canCreate} error={create.error} onSubmit={d => create.mutate(d, { onSuccess: made => void go(draftAt(made.id)) })} onCancel={() => void go('/')} />
        </>
      )}
    </Page>
  )
}

export function EditAgentPage() {
  const id = useParams().id!, options = useAgentOptions(), setup = useSetup(id), go = useNavigate(), s = setup.data
  // What the user started from: a reload in the background must not replace what they type.
  const [from, setFrom] = useState<AgentSetup>(), shown = from ?? s
  if (s && !from) setFrom(s)
  const save = useAction((d: Draft) => api.changeAgent(id, { digest: shown!.digest, ...changed(shown!, d) }), keys.agents, keys.setup, keys.memory)
  if (options.isPending || setup.isPending) return <Loading />
  if (!options.data || !shown) return <Page title="Edit agent"><Failed error={options.error ?? setup.error} onRetry={() => { void options.refetch(); void setup.refetch() }} /></Page>
  if (!shown.editable) return <Page title={shown.name}><p>{shown.why} <Link to={draftAt(id)}>Back to its chat</Link></p></Page>
  const outdated = s && s.digest !== shown.digest && !save.isPending && !save.isSuccess
  return (
    <Page title={`Edit ${shown.name}`} actions={<Link to={agentAt(id)}>{shown.deletable ? 'Switch off or delete' : 'Switch off'}</Link>}>
      {outdated && <Notice kind="warning">This agent was changed somewhere else. <Button onClick={() => setFrom(s)}>Show the new version</Button></Notice>}
      <AgentForm key={shown.digest} options={options.data} start={draftOf(shown)} setup={shown} action="Save changes" busy={save.isPending} error={save.error} onSubmit={d => save.mutate(d, { onSuccess: () => void go(draftAt(id)) })} onCancel={() => void go(draftAt(id))} />
    </Page>
  )
}
/** Only what is different goes to the backend. */
function changed(s: AgentSetup, d: Draft): AgentChange {
  const before = { ...valuesOf(draftOf(s)), model: s.model }, after = { ...valuesOf(d), model: d.model || null }
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => v !== before[k as keyof typeof before]))
}

interface Props { options: AgentOptions; start: Draft; /** When an agent is changed. */ setup?: AgentSetup; action: string; busy: boolean; blocked?: boolean; error: unknown; onSubmit: (draft: Draft) => void; onCancel: () => void }

function AgentForm({ options: o, start, setup, action, busy, blocked, error, onSubmit, onCancel }: Props) {
  const [d, set] = useState(start), change = (part: Partial<Draft>) => set(old => ({ ...old, ...part })), fixed = setup?.permissionsFixed ?? false
  const steps = Number(d.maxSteps), needsWeb = o.results.find(r => r.key === d.result)?.needsWeb && !d.may.includes('web')
  const models = [...setup ? [] : [{ value: '', name: o.mainModel ? `The same as Main Hermes (${o.mainModel})` : 'The same as Main Hermes' }], ...[...new Set([...setup?.model ? [setup.model] : [], ...o.models])].map(m => ({ value: m, name: m }))]
  const ready = d.name.trim() && d.role.trim() && d.instructions.trim() && Number.isInteger(steps) && steps >= 5 && steps <= 30 && !needsWeb
  return (
    <form aria-label={action} onSubmit={e => { e.preventDefault(); if (ready && !busy && !blocked) onSubmit(d) }}>
      <Field label="Name" value={d.name} maxLength={64} required autoComplete="off" onChange={e => change({ name: e.target.value })} hint={setup ? `Its name inside Hermes stays "${setup.id}".` : 'For example Price Analyst. Use at least one letter from a to z.'} />
      <Field label="Role" value={d.role} maxLength={300} required disabled={fixed} onChange={e => change({ role: e.target.value })} hint={fixed ? 'Fixed for the first three specialists.' : 'What it does, in one sentence. Main Hermes reads this to decide who gets a task.'} />
      <TextArea label="Instructions" rows={10} value={d.instructions} maxLength={20_000} required onChange={e => change({ instructions: e.target.value })} hint="Who the agent is, how it works and what it must avoid. Hermes keeps one text per agent, so general and special instructions both go here. The team's safety rules are added to it." />
      <Select label="Model" value={d.model} onChange={e => change({ model: e.target.value })} options={models} hint="Only models of the login that Main Hermes already uses. No other service is connected." />
      {fixed ? <p>Its permissions are fixed: {setup!.allowed.join(', ')}.</p> : (
        <>
          <Choices label="What it may do" options={o.permissions.map(p => ({ value: p.key, name: p.label, about: p.detail }))} chosen={d.may} onChange={may => change({ may: may as Permission[] })} />
          <Choices one label="What it hands in" options={o.results.map(r => ({ value: r.key, name: r.label, about: r.detail }))} chosen={[d.result]} onChange={([result]) => change({ result: result as Draft['result'] })} />
          {needsWeb && <Notice kind="warning">Leads need proof from a page. Allow websites above, or choose another kind of result.</Notice>}
        </>
      )}
      <Field label="Most steps in one task" type="number" min={5} max={30} value={d.maxSteps} onChange={e => change({ maxSteps: e.target.value })} hint="From 5 to 30. More steps can use more of your model allowance." />
      {!setup && <Choices label="Status" options={[{ value: 'on', name: 'Switched on', about: 'Main Hermes can give it work at once.' }]} chosen={d.enabled ? ['on'] : []} onChange={chosen => change({ enabled: chosen.includes('on') })} />}
      <Limits always={o.always} never={o.never} />
      {error ? <Notice kind="error">{errorText(error)}</Notice> : null}
      <Row><Button kind="primary" type="submit" disabled={!ready || busy || blocked}>{busy ? 'Working…' : action}</Button><Button onClick={onCancel} disabled={busy}>Cancel</Button></Row>
    </form>
  )
}

const Limits = ({ always, never }: { always: string[]; never: string[] }) => (
  <Section title="The same for every specialist">
    <p>It can always: {always.join('; ')}.</p>
    <p>It can never get: {never.join('; ')}. Nothing in this form and nothing in its instructions changes that.</p>
  </Section>
)

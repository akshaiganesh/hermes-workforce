import { useDeferredValue, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { SHARED, type Memory, type MemoryPlace } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgentName, useMemories, useMemoryPlaces, useProposals } from '../../api/queries.ts'
import { memoryAt, taskAt } from '../../parts/places.ts'
import { ReviewList } from '../../parts/Proposals.tsx'
import { Badge } from '../../ui/Badge.tsx'
import { Button } from '../../ui/Button.tsx'
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx'
import { Empty, errorText, Failed } from '../../ui/Empty.tsx'
import { Choices, Field, Select, TextArea } from '../../ui/Field.tsx'
import { FormDialog } from '../../ui/FormDialog.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page, Row, Rows, Section } from '../../ui/Page.tsx'
import { Pages } from '../../ui/Pages.tsx'
import { Time } from '../../ui/Time.tsx'

const MAX_ENTRY = 500 // what an agent may save at once; longer texts crowd out the rest
const KINDS: Record<Memory['kind'], string> = { note: 'Note', profile: 'About you', fact: 'Fact', rule: 'Rule', search: 'Search', page: 'Page', lead: 'Lead', decision: 'Decision', draft: 'Draft', outcome: 'Outcome', finding: 'Finding' }
const useOwner = () => { const name = useAgentName(); return (owner: string) => owner === SHARED ? 'Shared knowledge' : name(owner) }

/** Hermes refuses new entries when an agent's notes are full. */
function Fullness({ place: p }: { place: MemoryPlace }) {
  const bars = [{ name: 'Notes', used: p.used, limit: p.limit }, { name: 'About you', used: p.profileUsed ?? 0, limit: p.profileLimit }].filter(b => b.limit !== null)
  return bars.map(b => <p key={b.name} className="quiet">{b.name}: {Math.round(b.used / b.limit! * 100)}% full <meter min={0} max={b.limit!} high={b.limit! * 0.9} value={b.used} aria-label={`${b.name} used`} />{b.used > b.limit! * 0.9 && ' Almost full. Shorten or delete entries, or new ones are refused.'}</p>)
}

export function MemoriesPage() {
  const places = useMemoryPlaces(), proposals = useProposals(), title = useOwner()
  return (
    <Page title="Memory">
      <Section title={proposals.data?.length ? `To review (${proposals.data.length})` : 'To review'}>
        {proposals.data ? proposals.data.length ? <ReviewList proposals={proposals.data} /> : <p className="quiet">Nothing to review. What agents want to remember or share appears here first.</p> : proposals.error ? <Failed error={proposals.error} onRetry={() => void proposals.refetch()} /> : <Loading />}
      </Section>
      <Section title="Whose memory">
        {places.data ? (
          <Rows label="Memories">
            {places.data.map(p => <li key={p.owner}><Row><strong><Link to={memoryAt(p.owner)}>{title(p.owner)}</Link></strong><span className="quiet">{p.entries} {p.entries === 1 ? 'entry' : 'entries'}</span></Row><p>{ABOUT(p.owner)}</p><Fullness place={p} /></li>)}
          </Rows>
        ) : places.error ? <Failed error={places.error} onRetry={() => void places.refetch()} /> : <Loading />}
      </Section>
    </Page>
  )
}
const ABOUT = (owner: string) => owner === SHARED ? 'What the whole team reads. Only Main Hermes and you add to it.' : owner === 'default' ? 'Your personal memory, the same in Telegram and in this app. Specialists and groups never get it.' : 'Its own notes and its history of checked work. Other agents do not see it.'

export function MemoryPage() {
  const owner = useParams().owner!, title = useOwner()(owner), [params, set] = useSearchParams(), kind = params.get('kind') ?? '', [search, setSearch] = useState('')
  const list = useMemories(owner, { search: useDeferredValue(search.trim()), kind }), [adding, add] = useState(false), place = useMemoryPlaces().data?.find(p => p.owner === owner)
  const kinds: Memory['kind'][] = owner === SHARED ? ['fact', 'rule'] : owner === 'default' ? ['note', 'profile'] : owner === 'scout' ? ['note', 'search', 'page', 'lead'] : owner === 'qualifier' ? ['note', 'decision'] : owner === 'writer' ? ['note', 'draft', 'outcome'] : ['note', 'finding', 'lead', 'decision', 'draft', 'outcome', 'search', 'page']
  return (
    <Page title={title} actions={owner === SHARED && <Button kind="primary" onClick={() => add(true)}>Add knowledge</Button>}>
      <p>{ABOUT(owner)} <Link to="/memory">All memories</Link></p>
      {place && <Fullness place={place} />}
      <Row>
        <Field label="Search" type="search" value={search} onChange={e => setSearch(e.target.value)} />
        <Select label="Kind" value={kind} onChange={e => set(e.target.value ? { kind: e.target.value } : {}, { replace: true })} options={[{ value: '', name: 'Everything' }, ...kinds.map(k => ({ value: k, name: KINDS[k] }))]} />
      </Row>
      <Pages list={list} items={p => p.memories} empty={<Empty title={search || kind ? 'Nothing found' : 'Nothing remembered yet'}>{search && 'The search looks for these exact words.'}</Empty>} more="Show older">
        {all => <Rows label="Entries">{all.map(m => <Entry key={m.id} memory={m} />)}</Rows>}
      </Pages>
      <p className="quiet">Deleting an entry here does not remove the same words from old chats or from Hermes's backups.</p>
      {adding && <Add onClose={() => add(false)} />}
    </Page>
  )
}

function Entry({ memory: m }: { memory: Memory }) {
  const [open, setOpen] = useState<'edit' | 'delete' | null>(null), name = useAgentName(), close = () => { setOpen(null); remove.reset() }
  const remove = useAction((_: null) => api.removeMemory(m), keys.memory), confirm = useAction((_: null) => api.confirmMemory(m), keys.memory), own = m.kind === 'note' || m.kind === 'profile'
  const label = (m.title || m.text).slice(0, 60)
  return (
    <li>
      <Row><Badge>{KINDS[m.kind]}</Badge>{m.title && <strong>{m.title}</strong>}{m.old && <Badge kind="attention">Check again</Badge>}</Row>
      {m.text && <p style={{ whiteSpace: 'pre-wrap' }}>{m.text}</p>}
      <p className="quiet">{m.source && <>Source: {m.source}. </>}{!own && <>By {m.author === 'user' ? 'you' : name(m.author)}. </>}{m.checkedAt !== null ? <>Checked <Time at={m.checkedAt} />. </> : m.at !== null && <>Saved <Time at={m.at} />. </>}{m.taskId && <Link to={taskAt(m.taskId)}>Task</Link>}</p>
      {confirm.error && <Notice kind="error">{errorText(confirm.error)}</Notice>}
      <Row>
        <Button aria-label={`Correct: ${label}`} onClick={() => setOpen('edit')}>Correct</Button>
        <Button kind="danger" aria-label={`Delete: ${label}`} onClick={() => setOpen('delete')}>Delete</Button>
        {!own && <Button aria-label={`Still true: ${label}`} disabled={confirm.isPending} onClick={() => confirm.mutate(null)}>Still true</Button>}
      </Row>
      {open === 'edit' && <Edit memory={m} onClose={close} />}
      {open === 'delete' && <ConfirmDialog title="Delete this memory?" action="Delete" busy={remove.isPending} error={remove.error ? errorText(remove.error) : undefined} onClose={close} onConfirm={() => remove.mutate(null, { onSuccess: close })}>It is gone from the next message on, with its earlier versions. This cannot be undone.</ConfirmDialog>}
    </li>
  )
}

function Edit({ memory: m, onClose }: { memory: Memory; onClose: () => void }) {
  const [title, setTitle] = useState(m.title), [text, setText] = useState(m.text), save = useAction((change: { title?: string; text: string }) => api.editMemory(m, change), keys.memory)
  return (
    <FormDialog title="Correct this memory" action="Save" busy={save.isPending} disabled={!text.trim() || (!!m.title && !title.trim())} error={save.error} onClose={onClose} onSubmit={() => save.mutate({ text: text.trim(), ...(m.title && { title: title.trim() }) }, { onSuccess: onClose })}>
      {m.title && <Field label="Title" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />}
      <TextArea label="Text" rows={6} maxLength={4000} value={text} onChange={e => setText(e.target.value)} hint="Agents use the new text from their next message on." />
    </FormDialog>
  )
}

function Add({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<'fact' | 'rule'>('fact'), [title, setTitle] = useState(''), [text, setText] = useState(''), [source, setSource] = useState('')
  const save = useAction((entry: { kind: 'fact' | 'rule'; title: string; text: string; source?: string }, requestId) => api.shareMemory({ requestId, ...entry }), keys.memory)
  return (
    <FormDialog title="Add shared knowledge" action="Add" busy={save.isPending} disabled={!title.trim() || !text.trim()} error={save.error} onClose={onClose} onSubmit={() => save.mutate({ kind, title: title.trim(), text: text.trim(), ...(source.trim() && { source: source.trim() }) }, { onSuccess: onClose })}>
      <Notice kind="warning">Every specialist reads this, and words from it can end up in web searches. Leave out anything personal.</Notice>
      <Choices label="Kind" one options={[{ value: 'fact', name: 'Fact', about: 'Something that is true, such as what you sell.' }, { value: 'rule', name: 'Rule', about: 'How the team should work.' }]} chosen={[kind]} onChange={([k]) => setKind(k as 'fact' | 'rule')} />
      <Field label="Title" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
      <TextArea label="Text" maxLength={MAX_ENTRY} value={text} onChange={e => setText(e.target.value)} />
      <Field label="Source (optional)" maxLength={500} value={source} onChange={e => setSource(e.target.value)} />
    </FormDialog>
  )
}

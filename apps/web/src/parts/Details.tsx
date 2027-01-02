/** Who an agent is, beside its chat. */
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { api, fileAt } from '../api/client.ts'
import { useAction, useAgents, useChangeAgent, useChats, useMessages, useSetup } from '../api/queries.ts'
import { errorText, Failed } from '../ui/Empty.tsx'
import { Icon } from '../ui/Icon.tsx'
import { InlineText } from '../ui/InlineText.tsx'
import { Loading } from '../ui/Loading.tsx'
import { onTabKey } from '../ui/tabs.ts'
import { formatShort } from '../ui/Time.tsx'
import { aboutOf } from './about.ts'
import { Avatar, moodOf } from './Avatar.tsx'
import { Computer } from './Computer.tsx'
import { FaceButton } from './FaceButton.tsx'
import { madeIn } from './media.ts'
import { Pane } from './pane.tsx'
import { agentAt, chatAt, draftAt } from './places.ts'
import { AgentRoutines } from './Routines.tsx'
import { DetailSection } from './DetailSection.tsx'
import css from './Details.module.css'

const plain = (text: string) => text.replace(/[*_`#>|~]+/g, '').replace(/\s+/g, ' ').trim()

/** `id` is the chat that is open. */
export function AgentDetails({ agentId, id }: { agentId: string; id?: string }) {
  const a = useAgents().data?.find(x => x.id === agentId), go = useNavigate(), [tab, show] = useState<'Activity' | 'Library'>('Activity'), name = a?.name ?? agentId
  return (
    <Pane label="Conversation details" manage={() => void go(`${agentAt(agentId)}/edit`)}>
      <div className={css.face}><FaceButton id={agentId} mood={moodOf(a?.status)} /><Name agentId={agentId} name={name} /></div>
      <div className={css.tabs} role="tablist" aria-label="Details" onKeyDown={onTabKey}>{(['Activity', 'Library'] as const).map(t => <button key={t} type="button" role="tab" id={`tab-${t}`} aria-controls="tab-panel" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} onClick={() => show(t)}>{t}</button>)}</div>
      <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`} className={css.sections}>{tab === 'Activity' ? <Activity name={name} agentId={agentId} about={aboutOf(a)} /> : <Library agentId={agentId} {...(id && { id })} />}</div>
    </Pane>
  )
}

/** Only a name of our own team can be changed here. */
function Name({ agentId, name }: { agentId: string; name: string }) {
  const s = useSetup(agentId).data, { save } = useChangeAgent(agentId)
  return <strong>{s?.editable ? <InlineText label="Name" value={name} max={64} onSave={text => save({ name: text })} /> : name}</strong>
}
function About({ agentId, about }: { agentId: string; about: string }) {
  const s = useSetup(agentId).data, { save } = useChangeAgent(agentId), open = s?.editable && !s.permissionsFixed
  return about || open ? <DetailSection title="About"><div className={css.card}><p>{open ? <InlineText long label="Description" value={about} empty="Add a description" max={300} onSave={text => save({ role: text })} /> : about}</p></div></DetailSection> : null
}

function Activity({ name, agentId, about }: { name: string; agentId: string; about: string }) {
  return (
    <>
      <About agentId={agentId} about={about} />
      <AgentRoutines agentId={agentId} />
      <Computer agentId={agentId} name={name} />
    </>
  )
}

/** Earlier chats with the same agent. */
function Library({ agentId, id }: { agentId: string; id?: string }) {
  const team = useAction((_: null) => api.botChat(agentId)), list = useChats(agentId, {}), chats = list.data?.pages.flatMap(p => p.conversations) ?? [], go = useNavigate()
  return (
    <>
      <DetailSection title="Chats" action={<button type="button" onClick={() => void go(draftAt(agentId))}>New chat</button>}>
        {chats.length ? <ul className={css.card} aria-label="Chats with this Bot">{chats.map(c => <li key={c.id}><Link to={chatAt(agentId, c.id)} aria-current={c.id === id ? 'true' : undefined}><span className={css.words}><span>{plain(c.title || c.preview || 'New chat')}</span><span>{c.running ? 'Working' : c.updatedAt !== null ? formatShort(c.updatedAt) : ''}</span></span></Link></li>)}{list.hasNextPage && <li><button type="button" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}><span className={css.words}><span>Show more</span></span></button></li>}</ul> : list.isPending ? <div className={css.card}><Loading /></div> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : <div className={css.card}><p className="quiet">No chats yet</p></div>}
      </DetailSection>
      <DetailSection title="Team">
        <ul className={css.card}><li><button type="button" disabled={team.isPending} onClick={() => team.mutate(null, { onSuccess: c => void go(chatAt(agentId, c.id)) })}><Icon name="chat" size={18} /><span className={css.words}><span>Messages from other Bots</span>{team.error && <span>{errorText(team.error)}</span>}</span></button></li></ul>
      </DetailSection>
      {id && <Files agentId={agentId} id={id} />}
    </>
  )
}

/** What the agent made or wrote in the open chat, newest first. */
function Files({ agentId, id }: { agentId: string; id: string }) {
  const messages = useMessages(agentId, id).data?.pages.toReversed().flatMap(p => p.messages) ?? []
  const made = messages.flatMap(m => m.role === 'agent' ? madeIn(m.text).files.map(f => f.path) : m.tool?.name === 'write_file' && typeof (m.tool.args as { path?: unknown } | null)?.path === 'string' ? [(m.tool.args as { path: string }).path] : [])
  const all = [...new Set(made.reverse())].filter(p => /^[~/]/.test(p))
  return <DetailSection title="Files">{all.length ? <ul className={css.card} aria-label="Files from this chat">{all.map(p => <li key={p}><a href={fileAt(p)} target="_blank" rel="noopener noreferrer"><Icon name="file" size={18} /><span className={css.words}><span>{p.split('/').at(-1)}</span></span></a></li>)}</ul> : <div className={css.card}><p className="quiet">Files made in this chat appear here</p></div>}</DetailSection>
}

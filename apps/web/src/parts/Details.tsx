/** Who an agent is, beside its chat. What has nothing behind it yet is drawn and says so when it is used. */
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAgents, useChats } from '../api/queries.ts'
import { Failed } from '../ui/Empty.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Loading } from '../ui/Loading.tsx'
import { Select } from '../ui/Select.tsx'
import { onTabKey } from '../ui/tabs.ts'
import { formatShort } from '../ui/Time.tsx'
import { Avatar, moodOf } from './Avatar.tsx'
import { later } from './later.tsx'
import { Pane } from './pane.tsx'
import { agentAt, chatAt, draftAt } from './places.ts'
import css from './Details.module.css'

export const DetailSection = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => <section aria-label={title}><header><h2>{title}</h2>{action}</header>{children}</section>
const plain = (text: string) => text.replace(/[*_`#>|~]+/g, '').replace(/\s+/g, ' ').trim()

/** `id` is the chat that is open. */
export function AgentDetails({ agentId, id }: { agentId: string; id?: string }) {
  const a = useAgents().data?.find(x => x.id === agentId), go = useNavigate(), [tab, show] = useState<'Activity' | 'Library'>('Activity'), name = a?.name ?? agentId
  return (
    <Pane label="Conversation details" manage={a?.kind === 'custom' || a?.kind === 'built_in' ? () => void go(`${agentAt(agentId)}/edit`) : later(`Changing ${name}`)}>
      <div className={css.face}><Avatar id={agentId} size={64} mood={moodOf(a?.status)} /><strong>{name}</strong></div>
      <div className={css.tabs} role="tablist" aria-label="Details" onKeyDown={onTabKey}>{(['Activity', 'Library'] as const).map(t => <button key={t} type="button" role="tab" id={`tab-${t}`} aria-controls="tab-panel" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} onClick={() => show(t)}>{t}</button>)}</div>
      <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`} className={css.sections}>{tab === 'Activity' ? <Activity name={name} agentId={agentId} about={a?.role ?? a?.description ?? ''} /> : <Library agentId={agentId} {...(id && { id })} />}</div>
    </Pane>
  )
}

function Activity({ name, agentId, about }: { name: string; agentId: string; about: string }) {
  const [hidden, hide] = useState(false)
  return (
    <>
      {about && <DetailSection title="About"><div className={css.card}><p>{about}</p></div></DetailSection>}
      <DetailSection title="Routines"><div className={css.card}><p className="quiet">Routines are not shown here yet</p></div></DetailSection>
      {!hidden && <DetailSection title="Suggested" action={<button type="button" onClick={() => hide(true)}>Hide</button>}><ul className={css.card}><li><button type="button" onClick={later('Adding it to a meeting')}><Icon name="calendar" size={18} /><span className={css.words}><span>Add to meeting</span></span></button></li></ul></DetailSection>}
      <DetailSection title="Computer"><ul className={css.card}><li><button type="button" onClick={later('Its computer')}><span className={css.words}><span>{name}'s computer</span><span>Not connected</span></span><span className={css.screen}><Avatar id={agentId} size={24} mood="off" /></span></button></li></ul></DetailSection>
      <DetailSection title="Voice chat"><ul className={css.card}><li><div style={{ margin: '-3px -5px -3px 0', width: 'auto' }}><span className={css.words}><span>Voice</span></span><Select ghost label="Voice" value="none" options={[{ value: 'none', name: 'None' }]} onChange={later('Voice chat')} /></div></li></ul></DetailSection>
    </>
  )
}

/** Earlier chats with the same agent. */
function Library({ agentId, id }: { agentId: string; id?: string }) {
  const list = useChats(agentId, {}), chats = list.data?.pages.flatMap(p => p.conversations) ?? [], go = useNavigate()
  return (
    <>
      <DetailSection title="Chats" action={<button type="button" onClick={() => void go(draftAt(agentId))}>New chat</button>}>
        {chats.length ? <ul className={css.card} aria-label="Chats with this Bot">{chats.map(c => <li key={c.id}><Link to={chatAt(agentId, c.id)} aria-current={c.id === id ? 'true' : undefined}><span className={css.words}><span>{plain(c.title || c.preview || 'New chat')}</span><span>{c.running ? 'Working' : c.updatedAt !== null ? formatShort(c.updatedAt) : ''}</span></span></Link></li>)}{list.hasNextPage && <li><button type="button" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}><span className={css.words}><span>Show more</span></span></button></li>}</ul> : list.isPending ? <div className={css.card}><Loading /></div> : list.error ? <Failed error={list.error} onRetry={() => void list.refetch()} /> : <div className={css.card}><p className="quiet">No chats yet</p></div>}
      </DetailSection>
      <DetailSection title="Files"><div className={css.card}><p className="quiet">Files are not listed here yet</p></div></DetailSection>
    </>
  )
}

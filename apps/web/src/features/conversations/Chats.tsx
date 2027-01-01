import { useDeferredValue, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import type { Conversation } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgents, useChats } from '../../api/queries.ts'
import { Avatar } from '../../parts/Avatar.tsx'
import { agentAt, chatAt } from '../../parts/places.ts'
import { Roster } from '../../parts/Roster.tsx'
import { WorkforceNotice } from '../../parts/Workforce.tsx'
import { Badge } from '../../ui/Badge.tsx'
import { Button } from '../../ui/Button.tsx'
import { Empty, errorText, Failed } from '../../ui/Empty.tsx'
import { Field, Select } from '../../ui/Field.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Page, Row, Rows } from '../../ui/Page.tsx'
import { Pages } from '../../ui/Pages.tsx'
import { Tabs } from '../../ui/Tabs.tsx'
import { Time } from '../../ui/Time.tsx'
import css from './Chats.module.css'

export const chatTabs = (current: 'chats' | 'groups') => <Tabs label="Kind of chat" tabs={[{ to: '/chats', name: 'With one agent', current: current === 'chats' }, { to: '/groups', name: 'Groups', current: current === 'groups' }]} />
export const chatTitle = (c: Pick<Conversation, 'title' | 'preview'>) => c.title || c.preview || 'New chat'

export function ChatsPage() {
  const agents = useAgents(), [params, set] = useSearchParams(), agentId = params.get('agent') ?? agents.data?.find(a => a.isDefault)?.id ?? agents.data?.[0]?.id ?? '', archived = params.get('archived') === '1', off = agents.data?.find(a => a.id === agentId)?.enabled === false
  const [search, setSearch] = useState(''), list = useChats(agentId, { archived, search: useDeferredValue(archived ? '' : search.trim()) }), go = useNavigate()
  const create = useAction((agent: string, requestId) => api.createChat(agent, { requestId }), keys.chats(agentId))
  const choose = (name: string, value: string) => { create.reset(); set(old => { if (value) old.set(name, value); else old.delete(name); return old }, { replace: true }) }
  return (
    <Page title="Chats" actions={<Button kind="primary" disabled={!agentId || off || create.isPending} onClick={() => create.mutate(agentId, { onSuccess: chat => void go(chatAt(agentId, chat.id)) })}>New chat</Button>}>
      <div className={css.people}><Roster /></div>
      {chatTabs('chats')}
      {agents.error && !agents.data && <Failed error={agents.error} onRetry={() => void agents.refetch()} />}
      <Row>
        <Select label="Agent" value={agentId} onChange={e => choose('agent', e.target.value)} options={(agents.data ?? []).map(a => ({ value: a.id, name: a.name }))} />
        <Select label="Show" value={archived ? '1' : ''} onChange={e => choose('archived', e.target.value)} options={[{ value: '', name: 'Current chats' }, { value: '1', name: 'Archived chats' }]} />
        {!archived && <Field label="Search" type="search" value={search} onChange={e => setSearch(e.target.value)} />}
      </Row>
      {off && <p className="quiet">This agent is switched off, so it does not answer. <Link to={agentAt(agentId)}>Switch it on</Link></p>}
      {create.error && <><Notice kind="error">{errorText(create.error)}</Notice><WorkforceNotice /></>}
      {!agentId ? agents.isPending && <Loading /> : (
        <Pages list={list} items={p => p.conversations} more="Show older" empty={<Empty title={archived ? 'No archived chats' : search ? 'Nothing found' : 'No chats yet'}>{!archived && !search && 'Start one with the button above.'}</Empty>}>
          {all => (
            <Rows label="Chats">
              {[...new Map(all.map(c => [c.id, c])).values()].map(c => (
                <li key={c.id} className={css.chat}><Avatar id={agentId} size={36} mood={c.running ? 'working' : 'idle'} /><div>
                  <Row><strong><Link to={chatAt(agentId, c.id)}>{chatTitle(c)}</Link></strong>{c.running && <Badge kind="busy">Working</Badge>}{!/^(gui|local|)$/.test(c.source) && <span className="quiet">from {c.source}</span>}<span className="quiet"><Time at={c.updatedAt} /></span>{archived && <Restore agentId={agentId} id={c.id} title={chatTitle(c)} />}</Row>
                  {c.title && c.preview && <p className={`quiet ${css.preview}`}>{c.preview.slice(0, 160)}</p>}
                </div></li>
              ))}
            </Rows>
          )}
        </Pages>
      )}
    </Page>
  )
}

function Restore({ agentId, id, title }: { agentId: string; id: string; title: string }) {
  const restore = useAction((_: null, requestId) => api.updateChat(agentId, id, { requestId, archived: false }), keys.chats(agentId))
  return <><Button aria-label={`Restore ${title}`} disabled={restore.isPending} onClick={() => restore.mutate(null)}>Restore</Button>{restore.error && <Notice kind="error">{errorText(restore.error)}</Notice>}</>
}

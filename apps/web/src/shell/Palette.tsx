/** Ctrl+K: go anywhere by typing a few letters. It searches what the app has loaded already, so it answers at once. */
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import type { Conversation } from '@workforce/protocol'
import { latestChat, useAgentName } from '../api/queries.ts'
import { aboutOf } from '../parts/about.ts'
import { Avatar, GroupAvatar } from '../parts/Avatar.tsx'
import { chatAt, draftAt, groupAt } from '../parts/places.ts'
import { setPrefs, usePrefs } from '../parts/prefs.ts'
import { useRoster } from '../parts/Roster.tsx'
import { Icon, type IconName } from '../ui/Icon.tsx'
import { useModal } from '../ui/useModal.ts'
import type { Over } from './over.ts'
import css from './Palette.module.css'

interface Found { key: string; kind: string; name: string; about?: string; keys?: string; face: ReactNode; act: () => void }
const PER_KIND = 8
/** An agent opens where the sidebar opens it: in its last chat. */
export const openAt = (client: QueryClient, agentId: string) => { const last = latestChat(client, agentId); return last ? chatAt(agentId, last) : draftAt(agentId) }

export function Palette({ onClose, onOver }: { onClose: () => void; onOver: (what: Over) => void }) {
  const dialog = useModal(), id = useId(), go = useNavigate(), name = useAgentName(), client = useQueryClient(), { tiles, lines, hidden, hiddenKeys } = useRoster(), [words, setWords] = useState(''), [at, setAt] = useState(0)
  // What was loaded when it opened. A list that moves under the pointer would be worse than one that is a few seconds old.
  const chats = useMemo(() => {
    const known = client.getQueriesData<InfiniteData<{ conversations: Conversation[] }>>({ queryKey: ['chats'] }).flatMap(([, data]) => data?.pages.flatMap(p => p.conversations) ?? [])
    return [...new Map(known.map(c => [`${c.agentId} ${c.id}`, c])).values()].filter(c => !c.archived).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  }, [client])
  const sign = (icon: IconName) => <span className={css.sign}><Icon name={icon} size={19} /></span>, shown = [...tiles, ...lines]
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean)
  const all: Found[] = [
    ...[...shown, ...wanted.length ? hidden.filter(h => !shown.includes(h)) : []].map((e, i) => {
      const act = () => { if (hiddenKeys.includes(e.key)) setPrefs({ hidden: hiddenKeys.filter(k => k !== e.key) }); void go(e.agent ? openAt(client, e.agent.id) : groupAt(e.group.id)) }
      return { key: e.key, kind: 'Bots', name: e.name, about: (e.agent ? aboutOf(e.agent) : e.group.purpose) ?? '', ...(i < 9 && i < shown.length && { keys: `Alt ${i + 1}` }), face: e.agent ? <Avatar id={e.agent.id} size={32} /> : <GroupAvatar ids={e.group.agentIds} size={32} />, act }
    }),
    ...wanted.length ? chats.map(c => ({ key: `${c.agentId} ${c.id}`, kind: 'Chats', name: c.title || c.preview || 'New chat', about: name(c.agentId), face: <Avatar id={c.agentId} size={32} />, act: () => void go(chatAt(c.agentId, c.id)) })) : [],
    { key: 'bot', kind: 'Actions', name: 'New Bot', face: sign('plus'), act: () => onOver('bot') },
    { key: 'group', kind: 'Actions', name: 'New group chat', face: sign('agents'), act: () => onOver('group') },
    { key: 'routines', kind: 'Actions', name: 'Routines', face: sign('calendar'), act: () => onOver('routines') },
    { key: 'settings', kind: 'Actions', name: 'Settings', keys: 'Ctrl ,', face: sign('gear'), act: () => onOver('settings') },
    { key: 'keys', kind: 'Actions', name: 'Keyboard shortcuts', keys: 'Ctrl /', face: sign('keys'), act: () => onOver('keys') },
    { key: 'apps', kind: 'Actions', name: 'Connect apps', face: sign('apps'), act: () => onOver('apps') },
  ]
  const count: Record<string, number> = {}
  const found = all.filter(f => wanted.every(w => `${f.name} ${f.about ?? ''}`.toLowerCase().includes(w))).filter(f => (count[f.kind] = (count[f.kind] ?? 0) + 1) <= PER_KIND), here = Math.min(at, found.length - 1)
  const choose = (f: Found | undefined) => { if (f) { onClose(); f.act() } }
  useEffect(() => { document.getElementById(`${id}-${here}`)?.scrollIntoView({ block: 'nearest' }) }, [id, here])
  return (
    <dialog ref={dialog} className={css.palette} aria-label="Search" onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === dialog.current) onClose() }}>
      <div className={css.box}>
        <Icon name="search" size={19} />
        <input autoFocus role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={found.length ? `${id}-${here}` : undefined} aria-label="Search Bots, chats, settings" placeholder="Search Bots, chats, settings..." value={words}
          onChange={e => { setWords(e.target.value); setAt(0) }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt(found.length ? (here + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length : 0) }
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); choose(found[here]) }
          }} />
      </div>
      <div className={css.list} role="listbox" id={`${id}-list`} aria-label="Results">
        {found.map((f, i) => (
          <div key={`${f.kind} ${f.key}`} role="presentation">
            {f.kind !== found[i - 1]?.kind && <p role="presentation">{f.kind}</p>}
            <div role="option" id={`${id}-${i}`} aria-selected={i === here} className={css.option} onPointerMove={() => setAt(i)} onClick={() => choose(f)}>{f.face}<span className={css.words}><span>{f.name}</span>{f.about && <small>{f.about}</small>}</span>{f.keys && <kbd>{f.keys}</kbd>}</div>
          </div>
        ))}
        {!found.length && <p role="status" className={css.none}>No matching results</p>}
      </div>
    </dialog>
  )
}

const KEYS: [string, string][] = [['Search', 'Ctrl K'], ['Keyboard shortcuts', 'Ctrl /'], ['Settings', 'Ctrl ,'], ['Write a message', 'Ctrl I'], ['Small sidebar', 'Ctrl B'], ['Conversation details', 'Ctrl Alt B'], ['Next or previous Bot', 'Alt ↓ ↑'], ['A Bot by its place', 'Alt 1…9'], ['Menu of a Bot', 'Right-click']]
/** `Ctrl Enter` sends where the user chose that in the settings. */
export const Shortcuts = () => <dl className={css.keys}>{[...KEYS, ...(usePrefs().ctrlSends ? [['Send', 'Ctrl Enter'], ['New line', 'Enter']] : [['Send', 'Enter'], ['New line', 'Shift Enter']])].map(([what, keys]) => <div key={what}><dt>{what}</dt><dd>{keys!.split(' ').map(k => <kbd key={k}>{k}</kbd>)}</dd></div>)}</dl>

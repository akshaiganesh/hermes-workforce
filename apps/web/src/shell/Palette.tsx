/** Ctrl+K: go anywhere by typing a few letters. It searches what the app has loaded already, so it answers at once. */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import type { Conversation } from '@workforce/protocol'
import { useAgentName } from '../api/queries.ts'
import { Avatar, GroupAvatar } from '../parts/Avatar.tsx'
import { chatAt, draftAt, groupAt } from '../parts/places.ts'
import { useRoster } from '../parts/Roster.tsx'
import { Icon, type IconName } from '../ui/Icon.tsx'
import { FIRST, MORE } from './sections.ts'
import css from './Palette.module.css'

interface Found { key: string; kind: string; name: string; about?: string; face: ReactNode; to: string }
const PER_KIND = 6

export function Palette({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), id = useId(), go = useNavigate(), name = useAgentName(), client = useQueryClient(), { tiles, lines } = useRoster(), [words, setWords] = useState(''), [at, setAt] = useState(0)
  useEffect(() => { const d = dialog.current!; d.showModal(); return () => d.close() }, [])
  // What was loaded when it opened. A list that moves under the pointer would be worse than one that is a few seconds old.
  const chats = useMemo(() => {
    const known = client.getQueriesData<InfiniteData<{ conversations: Conversation[] }>>({ queryKey: ['chats'] }).flatMap(([, data]) => data?.pages.flatMap(p => p.conversations) ?? [])
    return [...new Map(known.map(c => [`${c.agentId} ${c.id}`, c])).values()].filter(c => !c.archived).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  }, [client])
  const sign = (icon: IconName) => <span className={css.sign}><Icon name={icon} /></span>
  const all: Found[] = [
    ...[...tiles, ...lines].map(e => e.agent ? { key: e.key, kind: 'Agents', name: e.name, about: e.agent.role ?? '', face: <Avatar id={e.agent.id} size={24} />, to: draftAt(e.agent.id) } : { key: e.key, kind: 'Groups', name: e.name, about: e.group.purpose, face: <GroupAvatar ids={e.group.agentIds} size={24} />, to: groupAt(e.group.id) }),
    ...chats.map(c => ({ key: `${c.agentId} ${c.id}`, kind: 'Chats', name: c.title || c.preview || 'New chat', about: name(c.agentId), face: <Avatar id={c.agentId} size={24} />, to: chatAt(c.agentId, c.id) })),
    ...[['New agent', '/agents/new', 'plus'], ['New group', '/groups?new=1', 'plus'], ['New goal', '/goals', 'flag'], ['New task', '/tasks/new', 'plus']].map(([n, to, icon]) => ({ key: to!, kind: 'Actions', name: n!, face: sign(icon as IconName), to: to! })),
    ...[...FIRST, ...MORE].map(s => ({ key: s.to, kind: 'Pages', name: s.name, face: sign(s.icon), to: s.to })),
  ]
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean), count: Record<string, number> = {}
  const found = all.filter(f => wanted.every(w => `${f.name} ${f.about ?? ''}`.toLowerCase().includes(w))).filter(f => (count[f.kind] = (count[f.kind] ?? 0) + 1) <= PER_KIND), here = Math.min(at, found.length - 1)
  const choose = (f: Found | undefined) => { if (f) { onClose(); void go(f.to) } }
  useEffect(() => { document.getElementById(`${id}-${here}`)?.scrollIntoView({ block: 'nearest' }) }, [id, here])
  return (
    <dialog ref={dialog} className={css.palette} aria-label="Search" onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === dialog.current) onClose() }}>
      <div className={css.box}>
        <Icon name="search" />
        <input autoFocus role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={found.length ? `${id}-${here}` : undefined} aria-label="Search agents, chats and pages" placeholder="Search" value={words}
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
            <div role="option" id={`${id}-${i}`} aria-selected={i === here} className={css.option} onPointerMove={() => setAt(i)} onClick={() => choose(f)}>{f.face}<span>{f.name}</span>{f.about && <small>{f.about}</small>}</div>
          </div>
        ))}
        {!found.length && <p role="status" className={css.none}>Nothing found</p>}
      </div>
    </dialog>
  )
}

const KEYS: [string, string][] = [['Search', 'Ctrl K'], ['These shortcuts', 'Ctrl /'], ['Write a message', 'Ctrl I'], ['Small sidebar', 'Ctrl B'], ['Details of the chat', 'Ctrl Alt B'], ['Settings', 'Ctrl ,'], ['Next or previous agent', 'Alt ↓ ↑'], ['An agent by its place', 'Alt 1…9'], ['Send', 'Enter'], ['New line', 'Shift Enter'], ['Menu of an agent', 'Right-click']]
export const Shortcuts = () => <dl className={css.keys}>{KEYS.map(([what, keys]) => <div key={what}><dt>{what}</dt><dd>{keys.split(' ').map(k => <kbd key={k}>{k}</kbd>)}</dd></div>)}</dl>

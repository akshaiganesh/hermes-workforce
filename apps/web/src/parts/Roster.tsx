/** Everyone the user can talk to: the favourites as tiles, then one line per agent and group with the last thing that was said. */
import { useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import type { Agent, Group } from '@workforce/protocol'
import { useAgentName, useAgents, useChats, useGroups } from '../api/queries.ts'
import { Menu, type Anchor, type MenuItem } from '../ui/Menu.tsx'
import { formatShort } from '../ui/Time.tsx'
import { Avatar, GroupAvatar, moodOf } from './Avatar.tsx'
import { agentAt, chatAt, draftAt, groupAt } from './places.ts'
import { setPrefs, usePrefs } from './prefs.ts'
import ui from '../ui/ui.module.css'
import css from './Roster.module.css'

const TILES = 3
export const groupKey = (id: string) => `group:${id}`

/** Who is shown, in order. The keyboard and the search use the same list. */
export function useRoster() {
  const agents = useAgents(), groups = useGroups().data?.pages.flatMap(p => p.groups) ?? [], { pinned, hidden } = usePrefs()
  const all = [...(agents.data ?? []).map(agent => ({ key: agent.id, name: agent.name, agent, group: undefined })), ...groups.map(group => ({ key: groupKey(group.id), name: group.name, agent: undefined, group }))]
  const top = pinned ?? all.filter(e => e.agent?.role).slice(0, TILES).map(e => e.key)
  const shown = all.filter(e => !hidden.includes(e.key))
  return { tiles: top.flatMap(key => shown.find(e => e.key === key) ?? []), lines: shown.filter(e => !top.includes(e.key)), hidden: all.filter(e => hidden.includes(e.key)), pinned: top, hiddenKeys: hidden, isPending: agents.isPending }
}
type Entry = ReturnType<typeof useRoster>['lines'][number]

export function Roster({ compact = false }: { compact?: boolean }) {
  const { tiles, lines, hidden, pinned, hiddenKeys, isPending } = useRoster(), go = useNavigate(), [menu, open] = useState<{ entry: Entry; at: Anchor }>()
  const onMenu = (entry: Entry) => (e: MouseEvent<HTMLElement>) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); open({ entry, at: e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: r.left + 24, y: r.bottom } }) }
  const pin = (key: string) => setPrefs({ pinned: pinned.includes(key) ? pinned.filter(k => k !== key) : [...pinned, key] })
  const items = ({ key, agent }: Entry): MenuItem[] => [
    { name: pinned.includes(key) ? 'Unpin' : 'Pin', icon: 'pin', onChoose: () => pin(key) },
    ...agent ? [
      { name: 'New chat', icon: 'plus' as const, disabled: !agent.enabled, onChoose: () => void go(draftAt(agent.id)) },
      { name: 'All chats', icon: 'chat' as const, onChoose: () => void go(`/chats?agent=${encodeURIComponent(agent.id)}`) },
      { name: 'About this agent', icon: 'agents' as const, onChoose: () => void go(agentAt(agent.id)) },
      ...agent.kind === 'custom' || agent.kind === 'built_in' ? [{ name: 'Rename and edit', icon: 'pencil' as const, onChoose: () => void go(`${agentAt(agent.id)}/edit`) }] : [],
    ] : [],
    { name: 'Hide from the sidebar', icon: 'hide', apart: true, onChoose: () => setPrefs({ hidden: [...hiddenKeys, key] }) },
  ]
  const draw = (e: Entry, tile: boolean) => <li key={e.key}>{e.agent ? <OfAgent agent={e.agent} tile={tile} onMenu={onMenu(e)} /> : <OfGroup group={e.group} tile={tile} onMenu={onMenu(e)} />}</li>
  return (
    <div className={css.roster} data-compact={compact}>
      {isPending && <div className={css.ghosts} role="status"><span className="unseen">Loading</span>{[0, 1, 2].map(i => <i key={i} />)}</div>}
      {tiles.length > 0 && <ul className={css.tiles} aria-label="Pinned">{tiles.map(e => draw(e, true))}</ul>}
      {lines.length > 0 && <ul className={css.lines} aria-label="Others">{lines.map(e => draw(e, false))}</ul>}
      {hidden.length > 0 && !compact && (
        <details className={css.hidden}><summary>Hidden ({hidden.length})</summary>
          <ul>{hidden.map(e => <li key={e.key}><button type="button" aria-label={`Bring back ${e.name}`} onClick={() => setPrefs({ hidden: hiddenKeys.filter(k => k !== e.key) })}>{e.name}<span>Bring back</span></button></li>)}</ul>
        </details>
      )}
      {menu && <Menu label={menu.entry.name} items={items(menu.entry)} at={menu.at} onClose={() => open(undefined)} />}
    </div>
  )
}

/** The words without the signs of Markdown, for one line. */
const plain = (text: string) => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>|~]+/g, '').replace(/\s+/g, ' ').trim()

interface Shown { tile: boolean; onMenu: (e: MouseEvent<HTMLElement>) => void }
function OfAgent({ agent: a, ...rest }: { agent: Agent } & Shown) {
  const last = useChats(a.id, {}).data?.pages[0]?.conversations[0], path = useLocation().pathname, mood = moodOf(a.status)
  const mine = [`/chats/${encodeURIComponent(a.id)}`, agentAt(a.id)].some(p => path === p || path.startsWith(`${p}/`))
  const words = mood === 'waiting' || mood === 'working' || !a.enabled ? a.statusReason : plain(last?.preview || last?.title || a.role || a.description || 'Start a chat')
  return <Line {...rest} to={!a.enabled ? agentAt(a.id) : last ? chatAt(a.id, last.id) : draftAt(a.id)} name={a.name} words={words} at={last?.updatedAt ?? null} here={mine} busy={mood === 'working'} attention={mood === 'waiting'}
    face={<Avatar id={a.id} size={rest.tile ? 60 : 40} mood={mood} />} />
}
function OfGroup({ group: g, ...rest }: { group: Group } & Shown) {
  const here = useLocation().pathname === groupAt(g.id), name = useAgentName()
  return <Line {...rest} to={groupAt(g.id)} name={g.name} words={g.purpose || g.agentIds.map(name).join(', ')} at={g.updatedAt} here={here} face={<GroupAvatar ids={g.agentIds} size={rest.tile ? 58 : 38} />} />
}

interface LineProps extends Shown { to: string; name: string; words: string; at: number | null; here: boolean; busy?: boolean; attention?: boolean; face: ReactNode }
/** The link is named after the agent alone. What it said comes after that as a description. */
const Line = ({ tile, onMenu, to, name, words, at, here, busy, attention, face }: LineProps) => (
  <Link to={to} className={tile ? css.tile : css.line} aria-current={here ? 'page' : undefined} aria-label={attention ? `${name}, needs attention` : name} aria-description={words} title={tile ? words : undefined} onContextMenu={onMenu}>
    <span className={css.face}>{face}{attention && <i className={css.attention} />}</span>
    <span className={css.name}>{name}</span>
    {!tile && <>{at !== null && <span className={css.at}>{formatShort(at)}</span>}<span className={`${css.words} ${busy ? ui.shimmer : ''}`}>{words}</span></>}
  </Link>
)

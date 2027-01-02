/** Everyone the user can talk to: the pinned ones as tiles, then one line per agent and group with the last thing that was said. */
import { useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import type { Agent, Group } from '@workforce/protocol'
import { useAgentName, useAgents, useChats, useGroups, useTasks, useWaiting } from '../api/queries.ts'
import { Failed } from '../ui/Empty.tsx'
import { Menu, type Anchor, type MenuItem } from '../ui/Menu.tsx'
import { aboutOf } from './about.ts'
import { Avatar, GroupAvatar, moodOf } from './Avatar.tsx'
import { chatOf } from './board.ts'
import { lastGiven } from './handoffs.ts'
import { chatAt, draftAt, groupAt } from './places.ts'
import { markRead, markUnread, setPrefs, usePrefs } from './prefs.ts'
import ui from '../ui/ui.module.css'
import css from './Roster.module.css'

export const groupKey = (id: string) => `group:${id}`

/** Whose chat holds something that only the user can settle. The chat shows the same things, see Waiting.tsx. */
function useCalling(agents: Agent[]): Set<string> {
  const { decisions, plans, stuck, held, memories } = useWaiting(), of = (id: string | null) => chatOf(id, agents)?.id ?? ''
  return new Set([...decisions.flatMap(d => [of(d.agentId), ...d.groupId ? [groupKey(d.groupId)] : []]), ...[...stuck, ...held].map(t => of(t.assigneeId)), ...memories.map(p => of(p.agentId)), ...plans.length ? [of(null)] : []])
}

/** Who is shown, in order. The keyboard and the search use the same list. */
export function useRoster() {
  const agents = useAgents(), groups = useGroups().data?.pages.flatMap(p => p.groups) ?? [], { pinned, hidden } = usePrefs(), calling = useCalling(agents.data ?? [])
  const all = [...(agents.data ?? []).map(agent => ({ key: agent.id, name: agent.name, agent, group: undefined })), ...groups.map(group => ({ key: groupKey(group.id), name: group.name, agent: undefined, group }))]
  const top = pinned ?? all.filter(e => e.agent?.isDefault).map(e => e.key)
  const shown = all.filter(e => !hidden.includes(e.key) || e.agent?.status === 'waiting' || calling.has(e.key)) // whoever needs the user comes back
  return { tiles: top.flatMap(key => shown.find(e => e.key === key) ?? []), lines: shown.filter(e => !top.includes(e.key)), hidden: all.filter(e => hidden.includes(e.key)), pinned: top, hiddenKeys: hidden, calling, isPending: agents.isPending, error: agents.data ? null : agents.error, retry: () => void agents.refetch() }
}
type Entry = ReturnType<typeof useRoster>['lines'][number]

export function Roster({ compact = false }: { compact?: boolean }) {
  const { tiles, lines, pinned, hiddenKeys, calling, isPending, error, retry } = useRoster(), go = useNavigate(), { unread } = usePrefs(), [menu, open] = useState<{ entry: Entry; at: Anchor }>()
  const onMenu = (entry: Entry) => (e: MouseEvent<HTMLElement>) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); open({ entry, at: e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: r.left + 24, y: r.bottom } }) }
  const pin = (key: string) => setPrefs({ pinned: pinned.includes(key) ? pinned.filter(k => k !== key) : [...pinned, key] })
  const items = ({ key, agent }: Entry): MenuItem[] => [
    { name: pinned.includes(key) ? 'Unpin' : 'Pin', icon: 'pin', onChoose: () => pin(key) },
    unread.includes(key) ? { name: 'Mark as read', icon: 'chat', onChoose: () => markRead(key) } : { name: 'Mark as unread', icon: 'chat', onChoose: () => markUnread(key) },
    ...agent ? [{ name: 'New chat', icon: 'plus' as const, disabled: !agent.enabled, onChoose: () => void go(draftAt(agent.id)) }] : [],
    { name: 'Hide from sidebar', icon: 'hide', apart: true, onChoose: () => setPrefs({ hidden: [...hiddenKeys, key] }) },
  ]
  const draw = (e: Entry, tile: boolean) => <li key={e.key}>{e.agent ? <OfAgent agent={e.agent} unread={unread.includes(e.key)} calls={calling.has(e.key)} tile={tile} onMenu={onMenu(e)} /> : <OfGroup group={e.group} unread={unread.includes(e.key)} calls={calling.has(e.key)} tile={tile} onMenu={onMenu(e)} />}</li>
  return (
    <div className={css.roster} data-compact={compact}>
      {isPending && <div className={css.ghosts} role="status"><span className="unseen">Loading</span><i /><i /><i /></div>}
      {error && <div className={css.failed}><Failed error={error} onRetry={retry} /></div>}
      {tiles.length > 0 && <ul className={css.tiles} aria-label="Pinned">{tiles.map(e => draw(e, true))}</ul>}
      {lines.length > 0 && <ul className={css.lines} aria-label="Others">{lines.map(e => draw(e, false))}</ul>}
      {menu && <Menu label={menu.entry.name} items={items(menu.entry)} at={menu.at} onClose={() => open(undefined)} />}
    </div>
  )
}

/** The words without the signs of Markdown, for one line. */
const plain = (text: string) => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>|~]+/g, '').replace(/\s+/g, ' ').trim()

interface Shown { tile: boolean; unread: boolean; /** Something waits for the user there. */ calls: boolean; onMenu: (e: MouseEvent<HTMLElement>) => void }
function OfAgent({ agent: a, calls, ...rest }: { agent: Agent } & Shown) {
  const last = useChats(a.id, {}).data?.pages[0]?.conversations[0], path = useLocation().pathname, mood = calls ? 'waiting' : moodOf(a.status)
  const name = useAgentName(), told = lastGiven(useTasks().data ?? [], a.id), news = told && told.startedAt! > (last?.updatedAt ?? 0) ? `Message from ${name(told.createdBy)}: ${told.title}` : ''
  const mine = path === draftAt(a.id) || path.startsWith(`${draftAt(a.id)}/`)
  const words = calls && a.status !== 'waiting' ? 'Something waits for you' : mood === 'waiting' || mood === 'working' || !a.enabled ? a.statusReason : plain(news || last?.preview || last?.title || aboutOf(a) || 'Start a chat')
  return <Line {...rest} to={last ? chatAt(a.id, last.id) : draftAt(a.id)} name={a.name} words={words} here={mine} lead={a.isDefault} busy={mood === 'working'} attention={mood === 'waiting'}
    face={<Avatar id={a.id} size={rest.tile ? 60 : 36} mood={mood} />} />
}
function OfGroup({ group: g, calls, ...rest }: { group: Group } & Shown) {
  const here = useLocation().pathname === groupAt(g.id), name = useAgentName()
  return <Line {...rest} to={groupAt(g.id)} name={g.name} words={calls ? 'Something waits for you' : g.purpose || g.agentIds.map(name).join(', ')} here={here} attention={calls} face={<GroupAvatar ids={g.agentIds} size={rest.tile ? 60 : 36} />} />
}

interface LineProps extends Omit<Shown, 'calls'> { to: string; name: string; words: string; here: boolean; busy?: boolean; attention?: boolean; /** It leads the others. */ lead?: boolean; face: ReactNode }
/** The link is named after the agent alone. What it said comes after that as a description. */
const Line = ({ tile, unread, onMenu, to, name, words, here, busy, attention, lead, face }: LineProps) => (
  <Link to={to} className={tile ? css.tile : css.line} aria-current={here ? 'page' : undefined} aria-label={attention ? `${name}, needs attention` : unread ? `${name}, unread` : name} data-unread={unread || undefined} aria-description={words} onContextMenu={onMenu}>
    <span className={css.face}>{face}{lead && tile && <i className={css.star}><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m8 3.900 1.250 2.550 2.800.400-2.030 1.970.480 2.780L8 10.300l-2.500 1.300.480-2.780L3.950 6.850l2.800-.400Z" fill="#f5f5f5" /></svg></i>}{attention ? <i className={css.attention} /> : unread && <i className={css.attention} data-unread />}</span>
    <span className={css.name}>{name}</span>
    {!tile && <span className={`${css.words} ${busy ? ui.shimmer : ''}`}>{words}</span>}
  </Link>
)

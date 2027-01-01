/** What agents tell each other: a quiet line in the chat, and everything they said when its name is pressed. */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { useAgentName, useArchivedTasks, useChats, useTask, useTasks } from '../api/queries.ts'
import { Button } from '../ui/Button.tsx'
import { Failed } from '../ui/Empty.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Loading } from '../ui/Loading.tsx'
import { Markdown } from '../ui/Markdown.tsx'
import { MenuButton } from '../ui/Menu.tsx'
import { Notice } from '../ui/Notice.tsx'
import { formatClock } from '../ui/Time.tsx'
import { Avatar } from './Avatar.tsx'
import { STATES } from './board.ts'
import { Bubble, Moment, needsMoment, runOf, type Line } from './Bubble.tsx'
import { between, type Given, type Told } from './handoffs.ts'
import { chatAt, draftAt } from './places.ts'
import parts from './parts.module.css'
import css from './Exchange.module.css'

type Open = (peer: string) => void
/** "Messaged Scout". Two are both named, more are one button with a list. */
export function ToldLine({ told: { way, peers, at }, onOpen }: { told: Told; onOpen: Open }) {
  const name = useAgentName(), [a, b, ...more] = peers as [string, ...string[]], many = `${peers.length} Bots`
  const chip = (id: string) => <button type="button" className={css.chip} data-paired={!!b || undefined} aria-label={`Open exchange with ${name(id)}`} title={name(id)} onClick={() => onOpen(id)}><Avatar id={id} size={16} /><span className="named">{name(id)}</span></button>
  return (
    <div className={css.told}>
      <span>{way === 'to' ? 'Messaged' : b ? 'Messages from' : 'Message from'}</span>
      {more.length > 0 ? <MenuButton label={`${many}, show list`} className={css.chip} items={peers.map(id => ({ name: name(id), face: <Avatar id={id} size={18} />, onChoose: () => onOpen(id) }))}><span className={css.faces}>{peers.slice(0, 3).map(id => <Avatar key={id} id={id} size={16} />)}</span><span>{many}</span></MenuButton>
        : <>{chip(a)}{b && <><span className={css.and}>and</span>{chip(b)}</>}</>}
      {at !== null && <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{formatClock(at)}</time>}
    </div>
  )
}

const MORE = 20
/** It lies over the chat, which stays as it was below it. There is nothing to write here: agents talk through their tasks. */
export function Exchange({ self, peer, onClose }: { self: string; peer: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), [home] = useState(() => document.getElementById('content')!), name = useAgentName(), board = useTasks(), old = useArchivedTasks(true), [shown, show] = useState(MORE), last = useChats(peer, {}).data?.pages[0]?.conversations[0]
  const all = between([...board.data ?? [], ...old.data ?? []], self, peer), tasks = all.slice(-shown)
  const said = tasks.flatMap(t => [{ task: t, who: t.createdBy, at: t.createdAt, answer: false }, { task: t, who: t.assigneeId, at: t.completedAt, answer: true }]).sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null, below = [...home.parentElement!.children].filter((e): e is HTMLElement => e !== box.current)
    for (const e of below) e.inert = true
    box.current!.focus()
    return () => { for (const e of below) e.inert = false; before?.focus({ preventScroll: true }) }
  }, [home])
  // It opens at the newest words, and stays there while answers load.
  const list = useRef<HTMLDivElement>(null), follow = useRef(true)
  useLayoutEffect(() => {
    const log = list.current!, grown = new ResizeObserver(() => { if (follow.current) log.scrollTop = log.scrollHeight })
    grown.observe(log.firstElementChild!); return () => grown.disconnect()
  }, [])
  const leave = () => { void box.current!.animate([{ opacity: 0, transform: 'translateY(20px)' }], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 120, fill: 'forwards' }).finished.then(onClose, () => {}) }
  return createPortal(
    <div ref={box} role="dialog" aria-label={`Exchange between ${name(self)} and ${name(peer)}`} tabIndex={-1} className={css.sheet} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); leave() } }}>
      <div className={parts.bar}>
        <div className={`${parts.pill} ${css.both}`}>
          <button type="button" onClick={leave}><Avatar id={self} size={24} /><span className="named">{name(self)}</span></button>
          <Icon name="swap" />
          <Link to={last ? chatAt(peer, last.id) : draftAt(peer)}><Avatar id={peer} size={24} /><span className="named">{name(peer)}</span></Link>
        </div>
      </div>
      <div ref={list} role="log" aria-label="What they said" aria-live="off" tabIndex={0} className={css.log} onScroll={e => { const l = e.currentTarget; follow.current = l.scrollHeight - l.scrollTop - l.clientHeight < 80 }}>
        <div className={css.words}>
          {all.length > shown && <Button className={css.earlier} onClick={() => { follow.current = false; show(shown + MORE) }}>Show earlier</Button>}
          {board.isPending ? <Loading /> : board.error && !board.data ? <Failed error={board.error} onRetry={() => void board.refetch()} /> : said.length === 0 && <p className="quiet">No messages from this agent yet</p>}
          <ol className={parts.messages}>
            {said.map(({ task: t, who, at, answer }, i) => {
              const line = (x: typeof said[number] | undefined): Line | undefined => x && { side: 'agent', who: x.who, at: x.at }, before = said[i - 1], moment = needsMoment(at, before && before.at), { first, last } = runOf(line(said[i])!, moment ? undefined : line(before), line(said[i + 1]))
              const shape = (children: ReactNode) => <li key={`${t.id} ${answer}`} data-role="agent" data-first={first} data-last={last} className={css.row}>{moment && <Moment at={at!} />}{children}</li>
              const bubble = (children: ReactNode) => <>{last && <span className={css.face}><Avatar id={who} size={22} /></span>}<Bubble side="agent" name={name(who)} at={at} shown={first && <span className={css.name} aria-hidden="true">{name(who)}</span>}>{children}</Bubble></>
              return shape(answer ? <Answer task={t} bubble={bubble} /> : bubble(<><strong>{t.title}</strong>{t.body && <p className={css.exact}>{t.body}</p>}</>))
            })}
          </ol>
        </div>
      </div>
      <div className={css.foot}><Button onClick={leave}>Close chat</Button></div>
    </div>, home.parentElement!)
}

/** The full answer is fetched only here: the board knows its first line. */
function Answer({ task: t, bubble }: { task: Given; bubble: (children: ReactNode) => ReactNode }) {
  const name = useAgentName()(t.assigneeId), { data, error, refetch } = useTask(t.id), r = data?.result
  if (data?.resultChecked === false) return <Notice kind="error">The guard did not accept the answer of {name}. Do not rely on it; it is not passed on to other tasks.</Notice>
  if (r) return bubble(
    <>
      <Markdown>{r.summary}</Markdown>
      <Points points={[...r.leads.map(l => [l.name, `${l.evidence}\n${l.url}`]), ...r.decisions.map(d => [d.name, `${d.verdict}. ${d.reason}`]), ...r.findings.map(f => [f.title, [f.text, f.source].filter(Boolean).join('\n')]), ...r.drafts.map(d => [d.name, d.text]), ...r.problems.map(p => ['Problem', p])] as [string, string][]} />
    </>)
  const why = (data ?? t).blockReason
  if (why && t.state === 'needs_you') return bubble(why)
  if (error && !data) return <Failed error={error} onRetry={() => void refetch()} />
  return <p className={`quiet ${css.state}`}>{t.state === 'done' || t.state === 'archived' ? data ? 'It ended without an answer.' : 'Loading the answer' : t.state === 'running' ? `${name} is working on it` : `${STATES[t.state].name}. ${why ?? STATES[t.state].means}`}</p>
}
const Points = ({ points }: { points: [string, string][] }) => points.length > 0 && <ul className={css.points}>{points.map(([title, text], i) => <li key={i}><strong>{title}</strong><p className={css.exact}>{text}</p></li>)}</ul>

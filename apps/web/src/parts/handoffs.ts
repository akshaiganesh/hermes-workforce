/** Work that one agent gave another, as the chats show it: "Messaged Scout" where it was given, "Message from Main Hermes" where it arrived. Read from the board, so a line never stands for a task that was refused. */
import type { Message, Task, ToolCall } from '@workforce/protocol'

export interface Told { id: string; way: 'to' | 'from'; /** The others, each once. */ peers: string[]; at: number | null }
/** What an agent did between two things it said. */
export interface Steps { id: string; tools: ToolCall[]; at: number | null }
export type Row = Message | Told | Steps
export const isSteps = (row: Row | undefined): row is Steps => !!row && 'tools' in row
export const isTold = (row: Row | undefined): row is Told => !!row && 'way' in row

export type Given = Task & { createdBy: string; assigneeId: string }
/** A plan that waits for the user has reached nobody yet, and one they refused never did. */
export const given = (t: Task): t is Given => !!t.createdBy && !!t.assigneeId && t.createdBy !== t.assigneeId && !!t.conversationId && (t.state === 'archived' ? t.startedAt !== null : t.state !== 'approval' && t.state !== 'held')

/** Hermes's own note that a task is done. The backend words it like this. */
const DONE = /^Task "(.+)" completed$/s
const answered = (m: Message) => m.role === 'notice' ? DONE.exec(m.text)?.[1] : undefined
/** Does a note speak of a task that is not among these? Then it may be off the board. */
export const misses = (messages: Message[], tasks: Task[]) => messages.some(m => { const title = answered(m); return title !== undefined && !tasks.some(t => t.title === title) })

/** The board counts in whole seconds, so within the same second only the order can tell: words before the task asked for it, an agent's words came after. */
const second = (at: number) => Math.floor(at / 1000)
const isBefore = (m: Message, at: number) => m.at !== null && (m.role === 'agent' ? second(m.at) < second(at) : second(m.at) <= second(at))

interface Chat { agentId: string; id: string; messages: Message[]; tasks: Task[]; /** Work arrives in the chat that is open for it: the newest one. */ newest: boolean; /** No older messages are left to load. */ whole: boolean }
/** What a chat shows, in order. Lines that follow each other and go the same way become one. */
export function rowsOf({ agentId, id, messages, tasks, newest, whole }: Chat): Row[] {
  const all = tasks.filter(given), mine = all.filter(t => t.createdBy === agentId && t.conversationId === id), rows: Row[] = []
  const events = [
    ...mine.map(t => ({ id: `to ${t.id}`, way: 'to' as const, peer: t.assigneeId, at: t.createdAt, begun: t.startedAt })),
    ...newest ? all.filter(t => t.assigneeId === agentId).map(t => ({ id: `from ${t.id}`, way: 'from' as const, peer: t.createdBy, at: t.startedAt, begun: t.startedAt })) : [],
  ].flatMap(e => e.at === null ? [] : [{ ...e, at: e.at, after: messages.findLastIndex(m => isBefore(m, e.at!)) }]).sort((a, b) => a.at - b.at || (a.begun ?? Infinity) - (b.begun ?? Infinity) || 0)
  const tell = ({ id, way, peer, at }: { id: string; way: Told['way']; peer: string; at: number | null }) => {
    const last = rows.at(-1)
    if (!isTold(last) || last.way !== way) rows.push({ id, way, peers: [peer], at })
    else if (!last.peers.includes(peer)) rows[rows.length - 1] = { ...last, peers: [...last.peers, peer] }
  }
  if (whole) events.filter(e => e.after < 0).forEach(tell)
  messages.forEach((m, i) => {
    const title = answered(m), task = title === undefined ? undefined : mine.find(t => t.title === title)
    if (task) tell({ id: m.id, way: 'from', peer: task.assigneeId, at: m.at })
    else if (m.role !== 'tool') { if (m.role !== 'agent' || m.text.trim()) rows.push(m) } // it can go to work without a word
    else if (m.tool) { const last = rows.at(-1); if (isSteps(last)) rows[rows.length - 1] = { ...last, tools: [...last.tools, m.tool] }; else rows.push({ id: `steps ${m.id}`, tools: [m.tool], at: m.at }) }
    events.filter(e => e.after === i).forEach(tell)
  })
  return rows
}

/** Everything two agents told each other, oldest first. */
export const between = (tasks: Task[], a: string, b: string) => tasks.filter(given).filter(t => t.createdBy === a && t.assigneeId === b || t.createdBy === b && t.assigneeId === a).sort((x, y) => (x.createdAt ?? 0) - (y.createdAt ?? 0))
/** The last thing another agent asked of this one. */
export const lastGiven = (tasks: Task[], agentId: string) => tasks.filter(given).filter(t => t.assigneeId === agentId && t.startedAt !== null).sort((a, b) => b.startedAt! - a.startedAt!)[0]

/** How the board is read: one column per task, and what the user can do with it. The backend checks every action again. */
import type { Agent, Task, TaskState } from '@workforce/protocol'

export const COLUMNS = [
  { id: 'needs_you', name: 'Needs you' }, { id: 'approval', name: 'Waits for your approval' }, { id: 'running', name: 'Running' }, { id: 'ready', name: 'Ready' }, { id: 'waiting', name: 'Waiting' },
  { id: 'held', name: 'On hold' }, { id: 'failed', name: 'Failed' }, { id: 'stopped', name: 'Stopped' }, { id: 'done', name: 'Done' },
] as const
export type Column = typeof COLUMNS[number]['id']
/** Shown even when empty, so that the board keeps its shape. */
export const ALWAYS: readonly Column[] = ['needs_you', 'running', 'waiting', 'done']

export function columnOf({ state, needsYou }: Task): Column {
  if (state === 'stopped') return needsYou ? 'needs_you' : 'stopped'
  return state === 'archived' ? 'done' : state
}

export const STATES: Record<TaskState, { name: string; kind: 'good' | 'busy' | 'attention' | 'bad' | 'neutral'; means: string }> = {
  approval: { name: 'Waits for your approval', kind: 'attention', means: 'It starts when you approve its plan.' },
  held: { name: 'On hold', kind: 'neutral', means: 'It does not start by itself: nobody has it yet, or it came from outside this app.' },
  waiting: { name: 'Waiting', kind: 'neutral', means: 'It starts when the tasks it needs are done.' },
  ready: { name: 'Ready', kind: 'neutral', means: 'It is next. One specialist works at a time.' },
  running: { name: 'Running', kind: 'busy', means: 'A specialist is working on it.' },
  needs_you: { name: 'Needs you', kind: 'attention', means: 'The specialist stopped and cannot go on alone.' },
  failed: { name: 'Failed', kind: 'bad', means: 'It ended with an error.' },
  stopped: { name: 'Stopped', kind: 'neutral', means: 'It stays stopped until you start it again.' },
  done: { name: 'Done', kind: 'good', means: 'It is finished.' },
  archived: { name: 'Archived', kind: 'neutral', means: 'It is off the board.' },
}

/** In whose chat something is settled: the one it comes from, or the leader for what has no agent here. */
export const chatOf = (agentId: string | null, agents: Agent[]) => agents.find(a => a.id === agentId) ?? agents.find(a => a.isDefault)

export function actionsFor({ state, assigneeId }: Task) {
  const is = (...states: TaskState[]) => states.includes(state)
  return {
    plan: is('approval'), start: is('held', 'needs_you', 'failed', 'stopped') && !!assigneeId, stop: is('running', 'ready', 'waiting'),
    edit: !is('running', 'done', 'archived'), archive: !is('running', 'archived'), followUp: is('done', 'archived'),
  }
}

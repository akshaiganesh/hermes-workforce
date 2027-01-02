/** Turns events from the backend into fresh lists. What an event carries whole is stored; everything else is loaded again,
 *  at once and then at most once per interval, because agents at work cause many events. */
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import type { Decision, ServerEvent } from '@workforce/protocol'
import { keys } from '../api/queries.ts'

const INTERVAL_MS = 400

/** The lists an event can have changed. */
function changedBy(event: ServerEvent): QueryKey[] {
  switch (event.type) {
    case 'conversations.changed': return [keys.chats(event.agentId)]
    case 'groups.changed': return [keys.groups]
    case 'tasks.changed': return [keys.tasks, keys.goals]
    case 'decision.needed': case 'decision.settled': return [keys.decisions]
    case 'memory.changed': return [keys.memory]
    case 'browsers.changed': return [keys.browsers]
    case 'routines.changed': return [keys.routines]
    case 'apps.changed': return [keys.apps]
    case 'activity': return event.item.kind?.startsWith('agent.') ? [keys.activity, keys.setup, keys.memory] : [keys.activity]
    case 'security': return [keys.audit, keys.setup]
    default: return []
  }
}

export class Refresher {
  private readonly due = new Map<string, QueryKey>()
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly client: QueryClient) {}

  readonly hear = (event: ServerEvent) => {
    if (event.type === 'agents.changed') this.client.setQueryData(keys.agents, event.agents)
    if (event.type === 'security') this.client.setQueryData(keys.security, event.state)
    // Loading the list takes a moment, and until then a card would offer an answer that no longer counts.
    if (event.type === 'decision.settled') this.client.setQueryData<Decision[]>([...keys.decisions, 'open'], old => old?.filter(d => d.id !== event.id))
    for (const key of changedBy(event)) this.due.set(JSON.stringify(key), key)
    if (this.due.size) this.timer ??= setTimeout(() => this.load(), 0)
  }
  stop() { clearTimeout(this.timer); this.timer = undefined; this.due.clear() }

  private load() {
    const keys = [...this.due.values()]
    this.due.clear()
    this.timer = keys.length ? setTimeout(() => this.load(), INTERVAL_MS) : undefined
    for (const queryKey of keys) void this.client.invalidateQueries({ queryKey })
  }
}

import type { AgentState, Task } from '@workforce/protocol'
import { Badge } from '../ui/Badge.tsx'
import { STATES } from './board.ts'

const AGENT: Record<AgentState, { name: string; kind: 'good' | 'busy' | 'attention' | 'neutral' }> = {
  available: { name: 'Available', kind: 'good' }, busy: { name: 'Busy', kind: 'busy' }, waiting: { name: 'Waiting for you', kind: 'attention' }, chat_only: { name: 'Chat only', kind: 'neutral' }, disabled: { name: 'Switched off', kind: 'neutral' }, offline: { name: 'Offline', kind: 'neutral' },
}
export const AgentBadge = ({ status }: { status: AgentState }) => <Badge kind={AGENT[status].kind}>{AGENT[status].name}</Badge>
export const TaskBadge = ({ state }: Pick<Task, 'state'>) => <Badge kind={STATES[state].kind}>{STATES[state].name}</Badge>

import type { IconName } from '../ui/Icon.tsx'

export interface Section { to: string; name: string; icon: IconName }
export const FIRST: Section[] = [
  { to: '/home', name: 'Home', icon: 'home' },
  { to: '/chats', name: 'Chats', icon: 'chat' },
  { to: '/tasks', name: 'Tasks', icon: 'tasks' },
  { to: '/approvals', name: 'Approvals', icon: 'hand' },
]
export const MORE: Section[] = [
  { to: '/agents', name: 'Agents', icon: 'agents' },
  { to: '/memory', name: 'Memory', icon: 'memory' },
  { to: '/activity', name: 'Activity', icon: 'activity' },
  { to: '/security', name: 'Security', icon: 'shield' },
  { to: '/settings', name: 'Settings', icon: 'gear' },
]

import type { IconName } from '../ui/Icon.tsx'

export interface Section { to: string; name: string; icon: IconName; holds: RegExp }
export const FIRST: Section[] = [
  { to: '/', name: 'Home', icon: 'home', holds: /^\/$/ },
  { to: '/chats', name: 'Chats', icon: 'chat', holds: /^\/(chats|groups)(\/|$)/ },
  { to: '/tasks', name: 'Tasks', icon: 'tasks', holds: /^\/(tasks|goals)(\/|$)/ },
  { to: '/approvals', name: 'Approvals', icon: 'hand', holds: /^\/approvals(\/|$)/ },
]
/** On a phone these are behind "More". */
export const MORE: Section[] = [
  { to: '/agents', name: 'Agents', icon: 'agents', holds: /^\/agents(\/|$)/ },
  { to: '/memory', name: 'Memory', icon: 'memory', holds: /^\/memory(\/|$)/ },
  { to: '/activity', name: 'Activity', icon: 'activity', holds: /^\/activity(\/|$)/ },
  { to: '/security', name: 'Security', icon: 'shield', holds: /^\/security(\/|$)/ },
  { to: '/settings', name: 'Settings', icon: 'gear', holds: /^\/settings(\/|$)/ },
]

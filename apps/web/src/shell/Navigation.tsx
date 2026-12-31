import { Link, useLocation } from 'react-router'
import { useWaiting } from '../api/queries.ts'
import { Page, Rows } from '../ui/Page.tsx'
import { ConnectionLabel } from './Connection.tsx'
import css from './Shell.module.css'

const FIRST = [
  { to: '/', name: 'Home', holds: /^\/$/ },
  { to: '/chats', name: 'Chats', holds: /^\/(chats|groups)(\/|$)/ },
  { to: '/tasks', name: 'Tasks', holds: /^\/(tasks|goals)(\/|$)/ },
  { to: '/approvals', name: 'Approvals', holds: /^\/approvals(\/|$)/ },
]
/** On a phone these are behind "More". */
const MORE = [
  { to: '/agents', name: 'Agents', holds: /^\/agents(\/|$)/ },
  { to: '/memory', name: 'Memory', holds: /^\/memory(\/|$)/ },
  { to: '/activity', name: 'Activity', holds: /^\/activity(\/|$)/ },
  { to: '/security', name: 'Security', holds: /^\/security(\/|$)/ },
  { to: '/settings', name: 'Settings', holds: /^\/settings(\/|$)/ },
]

export function Navigation() {
  const { pathname } = useLocation(), { approvals } = useWaiting(), here = (holds: RegExp) => holds.test(pathname) ? 'page' as const : undefined
  return (
    <nav className={css.nav} aria-label="Main">
      <ul>
        {FIRST.map(s => <li key={s.to}><Link to={s.to} aria-current={here(s.holds)}>{s.name}{s.to === '/approvals' && approvals > 0 && <span className={css.count} aria-label={`${approvals} waiting`}>{approvals}</span>}</Link></li>)}
        {MORE.map(s => <li key={s.to} className={css.large}><Link to={s.to} aria-current={here(s.holds)}>{s.name}</Link></li>)}
        <li className={css.small}><Link to="/more" aria-current={pathname === '/more' || MORE.some(s => s.holds.test(pathname)) ? 'page' : undefined}>More</Link></li>
      </ul>
      <ConnectionLabel />
    </nav>
  )
}

export const MorePage = () => <Page title="More"><Rows label="More pages">{MORE.map(s => <li key={s.to}><Link to={s.to}>{s.name}</Link></li>)}</Rows></Page>

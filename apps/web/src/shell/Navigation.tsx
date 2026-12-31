import { Link, useLocation } from 'react-router'
import { ConnectionLabel } from './Connection.tsx'
import css from './Shell.module.css'

const SECTIONS = [
  { to: '/', name: 'Home', holds: /^\/$/ },
  { to: '/chats', name: 'Chats', holds: /^\/(chats|groups)(\/|$)/ },
  { to: '/agents', name: 'Agents', holds: /^\/agents(\/|$)/ },
  { to: '/tasks', name: 'Tasks', holds: /^\/tasks(\/|$)/ },
  { to: '/approvals', name: 'Approvals', holds: /^\/approvals(\/|$)/ },
  { to: '/settings', name: 'Settings', holds: /^\/settings(\/|$)/ },
]

export function Navigation() {
  const { pathname } = useLocation()
  return (
    <nav className={css.nav} aria-label="Main">
      <ul>
        {SECTIONS.map(s => <li key={s.to}><Link to={s.to} aria-current={s.holds.test(pathname) ? 'page' : undefined}>{s.name}</Link></li>)}
      </ul>
      <ConnectionLabel />
    </nav>
  )
}

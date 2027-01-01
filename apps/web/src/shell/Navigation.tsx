import { Link, useLocation, useNavigate } from 'react-router'
import { useWaiting } from '../api/queries.ts'
import { Roster } from '../parts/Roster.tsx'
import { Icon } from '../ui/Icon.tsx'
import { MenuButton } from '../ui/Menu.tsx'
import { Page, Rows } from '../ui/Page.tsx'
import { ConnectionLabel } from './Connection.tsx'
import { FIRST, MORE, type Section } from './sections.ts'
import css from './Shell.module.css'

/** The agents come first. The sections of the app stand below them, and on a phone they are all that is left of the sidebar. */
export function Sidebar({ compact, onSearch }: { compact: boolean; onSearch: () => void }) {
  const go = useNavigate()
  return (
    <div className={css.sidebar} data-compact={compact}>
      <div className={css.tools}>
        <span className={css.brand}>Workforce</span>
        <button type="button" className={css.tool} aria-label="Search" title="Search (Ctrl+K)" onClick={onSearch}><Icon name="search" /></button>
        <MenuButton label="Add" icon="plus" className={css.tool} items={[
          { name: 'New chat', icon: 'chat', onChoose: () => void go('/chats/default') },
          { name: 'New agent', icon: 'agents', onChoose: () => void go('/agents/new') },
          { name: 'New group', icon: 'agents', onChoose: () => void go('/groups?new=1') },
          { name: 'New goal', icon: 'flag', apart: true, onChoose: () => void go('/goals') },
          { name: 'New task', icon: 'tasks', onChoose: () => void go('/tasks/new') },
        ]} />
      </div>
      <nav className={css.people} aria-label="Agents and groups"><Roster compact={compact} /></nav>
      <Navigation />
    </div>
  )
}

function Navigation() {
  const { pathname } = useLocation(), { approvals } = useWaiting(), here = (s: Section) => s.holds.test(pathname) ? 'page' as const : undefined
  const link = (s: Section) => <Link to={s.to} title={s.name} aria-current={here(s)}><span className={css.sign}><Icon name={s.icon} /></span><span className={css.word}>{s.name}</span>{s.to === '/approvals' && approvals > 0 && <span className={css.count} aria-label={`${approvals} waiting`}>{approvals}</span>}</Link>
  return (
    <nav className={css.nav} aria-label="Main">
      <ul>
        {FIRST.map(s => <li key={s.to}>{link(s)}</li>)}
        {MORE.map(s => <li key={s.to} className={`${css.large} ${s.to === '/settings' ? css.foot : ''}`}>{link(s)}</li>)}
        <li className={css.small}><Link to="/more" aria-current={pathname === '/more' || MORE.some(s => s.holds.test(pathname)) ? 'page' : undefined}><span className={css.sign}><Icon name="more" /></span><span className={css.word}>More</span></Link></li>
      </ul>
      <ConnectionLabel />
    </nav>
  )
}

export const MorePage = () => <Page title="More"><Rows label="More pages">{MORE.map(s => <li key={s.to}><Link to={s.to} className={css.moreLink}><Icon name={s.icon} />{s.name}</Link></li>)}</Rows></Page>

/** The pages that are not part of the present interface. Nothing links here; they answer at their addresses as before. */
import { Link } from 'react-router'
import { Icon } from '../ui/Icon.tsx'
import { Page, Rows } from '../ui/Page.tsx'
import { FIRST, MORE } from './sections.ts'

export const MorePage = () => <Page title="More"><Rows label="More pages">{[...FIRST, ...MORE].map(s => <li key={s.to}><Link to={s.to} style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Icon name={s.icon} />{s.name}</Link></li>)}</Rows></Page>

import { Link } from 'react-router'
import type { Activity } from '@workforce/protocol'
import { useAgentName } from '../api/queries.ts'
import { Row, Rows } from '../ui/Page.tsx'
import { Time } from '../ui/Time.tsx'
import { placeOf } from './places.ts'

export function Timeline({ items }: { items: Activity[] }) {
  const name = useAgentName()
  return (
    <Rows label="Activity">
      {items.map(a => {
        const place = placeOf(a) ?? (a.type === 'memory' ? { to: '/memory', name: 'Memory' } : a.type === 'security' ? { to: '/security', name: 'Security' } : null)
        return <li key={a.id}><Row><span className="quiet"><Time at={a.at} /></span>{a.agentId && <strong>{name(a.agentId)}</strong>}{place && <Link to={place.to}>{place.name}</Link>}</Row><p>{a.text}</p></li>
      })}
    </Rows>
  )
}

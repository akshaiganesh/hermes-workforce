import { useSearchParams } from 'react-router'
import type { ActivityType } from '@workforce/protocol'
import { useActivity, useAgents } from '../../api/queries.ts'
import { Timeline } from '../../parts/Timeline.tsx'
import { Empty } from '../../ui/Empty.tsx'
import { Select } from '../../ui/Field.tsx'
import { Page, Row } from '../../ui/Page.tsx'
import { Pages } from '../../ui/Pages.tsx'

const TYPES: { value: ActivityType | ''; name: string }[] = [
  { value: '', name: 'Everything' }, { value: 'chats', name: 'Chats' }, { value: 'tasks', name: 'Tasks' }, { value: 'groups', name: 'Groups' }, { value: 'agents', name: 'Agents' }, { value: 'approvals', name: 'Approvals' }, { value: 'memory', name: 'Memory' }, { value: 'security', name: 'Security' }, { value: 'devices', name: 'Devices' },
]

export function ActivityPage() {
  const [params, set] = useSearchParams(), agentId = params.get('agent') ?? '', type = TYPES.find(t => t.value === params.get('type'))?.value ?? '', agents = useAgents()
  const list = useActivity({ ...(agentId && { agentId }), ...(type && { type }) })
  const choose = (name: string, value: string) => set(old => { if (value) old.set(name, value); else old.delete(name); return old }, { replace: true })
  return (
    <Page title="Activity">
      <Row>
        <Select label="Type" value={type} onChange={e => choose('type', e.target.value)} options={TYPES} />
        <Select label="Agent" value={agentId} onChange={e => choose('agent', e.target.value)} options={[{ value: '', name: 'All agents' }, ...(agents.data ?? []).map(a => ({ value: a.id, name: a.name }))]} />
      </Row>
      <Pages list={list} items={p => p.items} empty={<Empty title="Nothing yet">{type || agentId ? 'Nothing matches this choice.' : 'What agents do appears here.'}</Empty>} more="Show older">{all => <Timeline items={all} />}</Pages>
    </Page>
  )
}

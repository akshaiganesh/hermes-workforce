import { useState } from 'react'
import { useNavigate } from 'react-router'
import type { GroupState } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useAgents } from '../../api/queries.ts'
import { groupAt } from '../../parts/places.ts'
import { Choices, Field, TextArea } from '../../ui/Field.tsx'
import { FormDialog } from '../../ui/FormDialog.tsx'

/** Create or change. Only Main Hermes and the specialists can take part. */
export function GroupForm({ group, onClose }: { group?: GroupState; onClose: () => void }) {
  const go = useNavigate(), team = useAgents().data?.filter(a => a.role !== null && (a.enabled || group?.agentIds.includes(a.id))) ?? []
  const [name, setName] = useState(group?.name ?? ''), [purpose, setPurpose] = useState(group?.purpose ?? ''), [members, setMembers] = useState<string[]>(group?.agentIds ?? [])
  const save = useAction(async (g: { name: string; purpose: string; agentIds: string[] }, requestId) => {
    if (!group) return void go(groupAt((await api.createGroup({ requestId, ...g })).id))
    const same = g.agentIds.length === group.agentIds.length && g.agentIds.every(a => group.agentIds.includes(a))
    await api.updateGroup(group.id, { requestId, ...(g.name !== group.name && { name: g.name }), ...(g.purpose !== group.purpose && { purpose: g.purpose }), ...(!same && { agentIds: g.agentIds }) })
  }, keys.groups)
  return (
    <FormDialog title={group ? 'Group settings' : 'New group chat'} action={group ? 'Save' : 'Create group chat'} busy={save.isPending} disabled={!name.trim() || members.length < 2} error={save.error} onClose={onClose}
      onSubmit={() => save.mutate({ name: name.trim(), purpose: purpose.trim(), agentIds: members }, { onSuccess: onClose })}>
      <Field label="Name" maxLength={80} value={name} onChange={e => setName(e.target.value)} />
      <TextArea label="Purpose" rows={3} maxLength={1000} value={purpose} onChange={e => setPurpose(e.target.value)} hint="Every member reads this." />
      {team.length < 2 ? <p className="quiet">There are no specialists in this Hermes yet, so there is nobody to put into a group.</p> : <Choices label="Members, at least two" options={team.map(a => ({ value: a.id, name: a.name, about: a.role ?? undefined }))} chosen={members} onChange={setMembers} />}
      {!members.includes('default') && members.length > 1 && <p className="quiet">Without Main Hermes nobody leads: everyone answers each message.</p>}
    </FormDialog>
  )
}

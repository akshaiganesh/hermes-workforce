/** What an agent has learned to do. Hermes keeps the skills; here they can be looked at and switched. */
import type { Skill } from '@workforce/protocol'
import type { Agents } from './agents.ts'
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'

const words = (name: string) => name.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase())

export class Skills {
  constructor(private readonly hermes: HermesConnection, private readonly agents: Agents) {}
  async list(agentId: string): Promise<Skill[]> {
    await this.agents.require(agentId)
    const rows = await this.hermes.http<any>('GET', `/api/skills?profile=${encodeURIComponent(agentId)}`, undefined, agentId)
    return (Array.isArray(rows) ? rows : rows.skills ?? []).map((s: any) => ({ name: s.name, title: words(s.name), description: s.description ?? '', category: words(s.category || 'other'), on: !!s.enabled, own: s.provenance !== 'bundled' }))
  }
  async switch(agentId: string, name: string, on: boolean): Promise<void> {
    if (!(await this.list(agentId)).some(s => s.name === name)) throw new AppError('skill_not_found', 404, 'That skill does not exist any more.')
    await this.hermes.http('PUT', '/api/skills/toggle', { name, enabled: on, profile: agentId }, agentId)
  }
}

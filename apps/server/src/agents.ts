import type { Agent } from '@workforce/protocol'
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'

const FRESH_MS = 5_000

export class Agents {
  private cached: { at: number; agents: Agent[] } | undefined
  constructor(private readonly hermes: HermesConnection) { hermes.on('state', () => { this.cached = undefined }) }

  async list(): Promise<Agent[]> {
    if (this.cached && Date.now() - this.cached.at < FRESH_MS) return this.cached.agents
    const { profiles } = await this.hermes.request<{ profiles: any[] }>('profiles.list', { include_sessions: false })
    const agents = profiles.map(p => ({ id: p.name, name: p.display_name || p.name, description: p.description ?? '', model: p.model || null, isDefault: !!p.is_default }))
    this.cached = { at: Date.now(), agents }
    return agents
  }

  /** Hermes accepts tasks for agents that do not exist and then never runs them, so names are checked here. */
  async require(...ids: string[]): Promise<void> {
    const known = new Set((await this.list()).map(a => a.id))
    const missing = ids.find(id => !known.has(id))
    if (missing !== undefined) throw new AppError('agent_not_found', 404, `There is no agent called "${missing}".`)
  }
}

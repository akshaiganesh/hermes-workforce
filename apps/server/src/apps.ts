/** Apps the user connects, such as a mailbox or a calendar. Hermes keeps the connections and runs the sign-in at the app itself: no password passes through here. */
import type { App, Connecting, ToolServer } from '@workforce/protocol'
import { EventEmitter } from 'node:events'
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'

const owner = { type: 'account' }, WAIT_MS = 60_000, CATALOG_MS = 10 * 60_000, LOGO_BYTES = 512 * 1024, LOGO_MS = 8000
const PICTURE = /^image\/(png|jpeg|webp|gif|svg\+xml|x-icon)/

export class Apps extends EventEmitter<{ changed: [] }> {
  private catalog: { at: number; rows: Promise<any[]> } | undefined
  private readonly logos = new Map<string, Promise<{ type: string; data: Buffer } | null>>()
  constructor(private readonly hermes: HermesConnection) {
    super()
    hermes.on('state', () => { this.catalog = undefined })
    hermes.on('event', e => { if (e.type === 'connection.update') this.emit('changed') })
  }

  private rows(): Promise<any[]> {
    if (this.catalog && Date.now() - this.catalog.at < CATALOG_MS) return this.catalog.rows
    const rows = this.hermes.request<any>('connectors.catalog', {}, WAIT_MS).then(r => r.connectors ?? [])
    this.catalog = { at: Date.now(), rows }; rows.catch(() => { this.catalog = undefined })
    return rows
  }
  async list(): Promise<App[]> {
    const [catalog, { connectors = [] }, { accounts = [] }] = await Promise.all([this.rows(), this.hermes.request<any>('connectors.list', { owner }, WAIT_MS), this.hermes.request<any>('connectors.accounts', {}, WAIT_MS)])
    const now = new Map<string, any>(connectors.map((c: any) => [c.connector, c]))
    return catalog.filter(c => now.get(c.slug)?.enabled !== false).map(c => {
      const row = now.get(c.slug), state = row?.connected ? 'connected' as const : ['failed', 'expired', 'revoked'].includes(row?.connection_status) ? 'problem' as const : row?.connection_status === 'pending' ? 'waiting' as const : 'off' as const
      const mine = accounts.filter((a: any) => a.connector === c.slug && !a.disabled && (a.active || state === 'problem')) // one that is not in use belongs to a sign-in that was never finished
      return { id: c.slug, name: c.name, description: /^Use .+ through Hermes$/.test(c.description) ? '' : c.description ?? '', category: c.category ?? 'Other', logo: !!c.logo_url, state, accounts: mine.map((a: any) => ({ id: a.connection_id, name: String(a.alias ?? '').startsWith(`${c.slug}_`) ? a.label || c.name : a.alias || a.label || c.name, works: !!a.active })) }
    })
  }

  async connect(id: string): Promise<Connecting> {
    const app = (await this.list()).find(a => a.id === id); if (!app) throw new AppError('app_not_found', 404, 'That app cannot be connected.')
    return this.progressOf(await this.hermes.request<any>('connectors.connect', { owner, connectors: [id], ...(app.state === 'problem' ? { reconnect: true } : {}) }, WAIT_MS))
  }
  /** Asks Hermes to look at once, so that the user does not wait for its next round. */
  async progress(operation: string): Promise<Connecting> {
    await this.hermes.request('connectors.operation.wake', { owner, op_id: operation }).catch(() => {})
    const now = this.progressOf(await this.hermes.request<any>('connectors.operation.status', { owner, op_id: operation }))
    if (now.state !== 'waiting') this.emit('changed')
    return now
  }
  private progressOf(operation: any): Connecting {
    const target = operation.targets?.[0]; if (!target) throw new AppError('hermes_error', 502, 'This app cannot be connected right now. Try again later.')
    const state = target.state === 'connected' ? 'connected' as const : target.state === 'pending' || target.state === 'initiated' ? operation.settled ? 'failed' as const : 'waiting' as const : 'failed' as const
    return { id: operation.op_id, app: target.name, state, url: webAddress(target.connect_url), detail: state === 'failed' ? target.detail || 'The sign-in was not finished.' : '' }
  }
  async disconnect(account: string): Promise<void> { await this.hermes.request('connectors.accounts.remove', { connection_id: account }, WAIT_MS); this.emit('changed') }

  /** Fetched here because the page may load nothing from elsewhere. Only addresses from Hermes's own catalogue are asked. */
  logo(id: string): Promise<{ type: string; data: Buffer } | null> {
    let logo = this.logos.get(id)
    if (!logo) { logo = this.fetchLogo(id).catch(() => null); this.logos.set(id, logo); void logo.then(l => { if (!l) setTimeout(() => this.logos.delete(id), 60_000).unref() }) }
    return logo
  }
  private async fetchLogo(id: string) {
    const url = webAddress((await this.rows()).find(c => c.slug === id)?.logo_url); if (!url) return null
    const answer = await fetch(url, { signal: AbortSignal.timeout(LOGO_MS) }), type = answer.headers.get('content-type') ?? ''
    if (!answer.ok || !PICTURE.test(type)) return null
    const data = Buffer.from(await answer.arrayBuffer())
    return data.length && data.length <= LOGO_BYTES ? { type, data } : null
  }

  // ---- Tool servers, added by their address -----------------------------------------------------------------------------

  async servers(): Promise<ToolServer[]> { return ((await this.hermes.http<any>('GET', '/api/mcp/servers')).servers ?? []).map((s: any) => ({ name: s.name, address: s.url || s.command || '', on: s.enabled !== false })) }
  async addServer(name: string, address: string): Promise<void> {
    if (!webAddress(address)) throw new AppError('invalid_request', 400, 'The address must start with https://.')
    if ((await this.servers()).some(s => s.name === name)) throw new AppError('name_taken', 409, 'There is already a connection with that name.')
    await this.hermes.http('POST', '/api/mcp/servers', { name, url: address }); await this.reload()
  }
  async switchServer(name: string, on: boolean): Promise<void> { await this.hermes.http('PUT', `/api/mcp/servers/${encodeURIComponent(name)}/enabled`, { enabled: on }); await this.reload() }
  async removeServer(name: string): Promise<void> { await this.hermes.http('DELETE', `/api/mcp/servers/${encodeURIComponent(name)}`); await this.reload() }
  private async reload() { await this.hermes.request('reload.mcp', { confirm: true }, WAIT_MS).catch(() => {}); this.emit('changed') }
}

/** An address a browser may open. Anything else, such as a script, is dropped. */
export const webAddress = (value: unknown): string | null => { try { const u = new URL(String(value)); return u.protocol === 'https:' || u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname) ? u.href : null } catch { return null } }

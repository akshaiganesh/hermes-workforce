/** The few settings of Hermes that the user can see and change here: when it asks first, and where else it can be written to. */
import type { HermesSettings } from '@workforce/protocol'
import type { HermesConnection } from './hermes/connection.ts'

const NAMES: Record<string, string> = { telegram: 'Telegram', whatsapp: 'WhatsApp', whatsapp_cloud: 'WhatsApp', discord: 'Discord', slack: 'Slack', signal: 'Signal', photon: 'iMessage', bluebubbles: 'iMessage', sms: 'SMS', email: 'Email', matrix: 'Matrix', teams: 'Teams' }

export class Settings {
  constructor(private readonly hermes: HermesConnection) {}
  async read(): Promise<HermesSettings> {
    const [asks, status] = await Promise.all([this.hermes.request<any>('config.get', { key: 'approvals.mode' }), this.hermes.http<any>('GET', '/api/status')])
    return { asks: asks.value === 'manual' ? 'always' : asks.value === 'off' ? 'never' : 'smart', messengers: Object.entries<any>(status.gateway_platforms ?? {}).map(([id, p]) => ({ name: NAMES[id] ?? id.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase()), works: p.state === 'connected' })) }
  }
  /** `never` cannot be chosen here: nobody should switch all questions off with one click. */
  async ask(when: 'smart' | 'always'): Promise<void> { await this.hermes.request('config.set', { key: 'approvals.mode', value: when === 'always' ? 'manual' : 'smart' }) }
}

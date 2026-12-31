/** A stand-in for Telegram's bot API, so Hermes's real Telegram code runs without the user's bot. */
import http from 'node:http'
import type { AddressInfo } from 'node:net'

export class Telegram {
  readonly sent: { method: string; text: string }[] = []
  private readonly queue: object[] = []
  private next = 1
  private server!: http.Server
  async start(): Promise<this> {
    this.server = http.createServer((req, res) => { let body = ''; req.on('data', d => { body += d }); req.on('end', () => void this.answer(req.url!, body, r => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, result: r })) })) })
    await new Promise<void>(r => this.server.listen(0, '127.0.0.1', r))
    return this
  }
  close() { this.server.closeAllConnections(); this.server.close() }
  say(text: string) { this.queue.push({ update_id: this.next, message: { message_id: this.next++, date: Math.floor(Date.now() / 1000), text, from: { id: 111, is_bot: false, first_name: 'U' }, chat: { id: 111, type: 'private', first_name: 'U' } } }) }
  get config() { return `platforms:\n  telegram:\n    enabled: true\n    extra: {base_url: "http://127.0.0.1:${(this.server.address() as AddressInfo).port}"}\n` }
  readonly env = 'TELEGRAM_BOT_TOKEN=7000000001:AAFakeFakeFakeFakeFakeFakeFakeFake123\nTELEGRAM_ALLOWED_USERS=111\n'
  private async answer(url: string, body: string, reply: (r: unknown) => void) {
    const method = url.split('/').pop()!.split('?')[0]!
    let p: any = {}; try { p = body.startsWith('{') ? JSON.parse(body) : Object.fromEntries(new URLSearchParams(body)) } catch { /* a file upload */ }
    const chat = { id: 111, type: 'private', first_name: 'U' }
    if (method === 'getUpdates') { for (let i = 0; i < 20 && !this.queue.length; i++) await new Promise(r => setTimeout(r, 100)); return reply(this.queue.splice(0)) }
    if (method === 'getMe') return reply({ id: 7000000001, is_bot: true, first_name: 'T', username: 'standin_bot' })
    if (method === 'getWebhookInfo') return reply({ url: '', has_custom_certificate: false, pending_update_count: 0 })
    if (method === 'getChat') return reply({ ...chat, accent_color_id: 0, max_reaction_count: 1 })
    if (/^(send|edit)/.test(method) && method !== 'sendChatAction') { this.sent.push({ method, text: String(p.text ?? '') }); return reply({ message_id: 1000 + this.next++, date: 1, chat, text: p.text ?? 'x' }) }
    reply(method.startsWith('get') ? [] : true)
  }
}

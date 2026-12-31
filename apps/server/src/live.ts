/** The browser side of the live connection: who is connected, what they watch, and sending them events. */
import type { WebSocket } from 'ws'
import { Check } from 'typebox/value'
import { ClientEvent, type ServerEvent } from '@workforce/protocol'
import type { Conversations } from './conversations.ts'
import { AppError } from './errors.ts'

const MAX_BACKLOG_BYTES = 4 * 1024 * 1024
const MAX_WATCHED = 20
const PING_MS = 25_000

interface Browser { ws: WebSocket; deviceId: string; watching: Set<string>; alive: boolean }

export class Live {
  private readonly browsers = new Set<Browser>()
  private readonly timer: NodeJS.Timeout

  constructor(private readonly conversations: Conversations, private readonly stillPaired: (deviceId: string) => boolean) {
    conversations.on('event', (c, event) => this.toWatchers(c.id, { type: 'conversation.event', agentId: c.agentId, conversationId: c.id, event }))
    conversations.on('reset', c => this.toWatchers(c.id, { type: 'conversation.state', state: conversations.describe(c) }))
    this.timer = setInterval(() => this.checkAll(), PING_MS).unref()
  }

  add(ws: WebSocket, deviceId: string, first: ServerEvent) {
    const browser: Browser = { ws, deviceId, watching: new Set(), alive: true }
    this.browsers.add(browser)
    ws.on('pong', () => { browser.alive = true })
    ws.on('error', () => {})
    ws.on('close', () => { this.browsers.delete(browser); for (const id of browser.watching) this.count(id, -1) })
    ws.on('message', data => void this.receive(browser, String(data)))
    this.send(browser, first)
  }

  broadcast(event: ServerEvent) { for (const b of this.browsers) this.send(b, event) }

  disconnect(deviceId: string) { for (const b of this.browsers) if (b.deviceId === deviceId) b.ws.close(4401, 'Device removed') }

  close() {
    clearInterval(this.timer)
    for (const b of this.browsers) b.ws.close(1001, 'Server stopping')
  }

  private async receive(browser: Browser, text: string) {
    let message: unknown
    try { message = JSON.parse(text) } catch { /* reported below */ }
    if (!Check(ClientEvent, message)) return this.send(browser, { type: 'error', code: 'invalid_request', message: 'Unknown message.' })
    const { agentId, conversationId: id } = message
    if (message.type === 'unwatch') { if (browser.watching.delete(id)) this.count(id, -1); return }
    try {
      if (browser.watching.size >= MAX_WATCHED && !browser.watching.has(id)) throw new AppError('too_many_watched', 429, 'Too many conversations open at once.')
      const c = await this.conversations.follow(agentId, id)
      if (browser.ws.readyState !== browser.ws.OPEN) return
      // State and subscription happen in the same step, so no event falls between them.
      if (!browser.watching.has(id)) { browser.watching.add(id); this.count(id, 1) }
      this.send(browser, { type: 'conversation.state', state: this.conversations.describe(c) })
    } catch (error) {
      const known = error instanceof AppError ? error : new AppError('hermes_error', 502, 'Hermes could not open this conversation.')
      this.send(browser, { type: 'error', code: known.code, message: known.message, conversationId: id })
    }
  }

  private toWatchers(id: string, event: ServerEvent) { for (const b of this.browsers) if (b.watching.has(id)) this.send(b, event) }

  private send(browser: Browser, event: ServerEvent) {
    if (browser.ws.readyState !== browser.ws.OPEN) return
    // A browser that cannot keep up reconnects and gets the current state instead of an ever-growing queue.
    if (browser.ws.bufferedAmount > MAX_BACKLOG_BYTES) return browser.ws.close(1013, 'Too slow')
    browser.ws.send(JSON.stringify(event))
  }

  private count(id: string, change: number) {
    const n = (this.conversations.viewers.get(id) ?? 0) + change
    if (n > 0) this.conversations.viewers.set(id, n); else this.conversations.viewers.delete(id)
  }

  private checkAll() {
    for (const b of this.browsers) {
      if (!this.stillPaired(b.deviceId)) b.ws.close(4401, 'Device removed')
      else if (!b.alive) b.ws.terminate()
      else { b.alive = false; b.ws.ping() }
    }
  }
}

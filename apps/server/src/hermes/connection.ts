/** One long-lived connection to the Hermes gateway, able to act for every agent it serves.
 *  Reconnects by itself. Requests fail at once while it is down; callers retry with the same request id. */
import { EventEmitter } from 'node:events'
import WebSocket from 'ws'
import { JsonRpcRequestChannel, reconnectBackoffDelayMs, wireFrameText } from '@workforce/hermes-client'
import { AppError, hermesUnavailable } from '../errors.ts'
import { TicketHelper } from './tickets.ts'

export interface HermesEvent {
  type: string
  session_id?: string
  seq?: number
  replay_epoch?: string
  execution_generation?: number
  payload?: any
}
interface Events { event: [HermesEvent]; state: ['connected' | 'disconnected'] }

const REQUEST_TIMEOUT_MS = 20_000
const OPEN_TIMEOUT_MS = 10_000

export class HermesConnection extends EventEmitter<Events> {
  connected = false
  /** The gateway's build, for the version check. */
  codeSha: string | undefined
  /** Main Hermes's home folder, as Hermes reports it. */
  home: string | undefined
  /** Changes every time the gateway starts. */
  instanceId: string | undefined
  private stopped = true
  private helper: TicketHelper | undefined
  private socket: WebSocket | undefined
  private timer: NodeJS.Timeout | undefined
  private attempt = 0
  private readonly channel = new JsonRpcRequestChannel({
    clientIdentity: () => ({ name: 'cluster' }),
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    unrefTimers: true,
    onEvent: event => this.receive(event as HermesEvent),
    onHeartbeatFailure: () => this.socket?.terminate(),
  })

  constructor(private readonly options: { bin: string }) { super(); this.setMaxListeners(20) } // one for each part of this server that follows Hermes

  start() {
    if (!this.stopped) return
    this.stopped = false
    void this.open()
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    this.helper?.close()
    this.socket?.terminate()
  }

  /** Resolves when connected; rejects after `ms`. */
  async ready(ms: number): Promise<void> {
    if (this.connected) return
    await new Promise<void>((resolve, reject) => {
      const done = (state: string) => {
        if (state !== 'connected') return
        clearTimeout(timer); this.off('state', done); resolve()
      }
      const timer = setTimeout(() => { this.off('state', done); reject(hermesUnavailable()) }, ms)
      this.on('state', done)
    })
  }

  async request<T>(method: string, params: Record<string, unknown> = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
    if (!this.connected) throw hermesUnavailable()
    try {
      return await this.channel.request<T>(method, params, timeoutMs)
    } catch (error) {
      const code = (error as { code?: unknown }).code
      if ((error as Error).name !== 'GatewayTransportError') throw error
      // No reply is not a failure: Hermes may have acted. The caller retries with the same id.
      if (code === 'no_reply') throw new AppError('hermes_timeout', 504, 'This took too long. Try again.')
      throw hermesUnavailable()
    }
  }

  /** Hermes's HTTP API: the task board, and each agent's memory. Each request spends one ticket. `profile`: the agent it is about. */
  async http<T>(method: string, path: string, body?: unknown, profile?: string, withinMs = REQUEST_TIMEOUT_MS): Promise<T> {
    const helper = this.helper
    if (!this.connected || !helper) throw hermesUnavailable()
    const { api_origin } = await helper.endpoint
    const ticket = await helper.ticket('native-http', profile)
    let response: Response
    try {
      response = await fetch(api_origin + path, {
        method, signal: AbortSignal.timeout(withinMs), redirect: 'error',
        headers: { 'x-hermes-gateway-ticket': ticket, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (error) {
      if ((error as Error).name === 'TimeoutError') throw new AppError('hermes_timeout', 504, 'This took too long. Try again.')
      throw hermesUnavailable()
    }
    const text = await response.text()
    if (response.ok) return JSON.parse(text)
    let detail = ''
    try { const d = JSON.parse(text).detail; if (typeof d === 'string') detail = d } catch { /* not JSON */ }
    if (response.status >= 500) throw new AppError('hermes_error', 502, detail || 'Something went wrong. Try again.')
    throw new AppError('hermes_refused', response.status, detail || 'This was not accepted.')
  }

  /** Open a plugin WebSocket (the task board's change feed). */
  async plugin(path: string): Promise<WebSocket> {
    const helper = this.helper
    if (!this.connected || !helper) throw hermesUnavailable()
    const { api_origin } = await helper.endpoint
    return new WebSocket(api_origin.replace(/^http/, 'ws') + path, {
      handshakeTimeout: OPEN_TIMEOUT_MS, headers: { 'x-hermes-gateway-ticket': await helper.ticket('native-http') },
    })
  }

  private async open() {
    // A helper is tied to the gateway process it found, so every attempt uses a fresh one.
    const helper = this.helper = new TicketHelper(this.options.bin)
    try {
      const endpoint = await helper.endpoint
      const ticket = await helper.ticket('interactive')
      if (this.stopped) return
      const socket = this.socket = new WebSocket(endpoint.api_origin.replace(/^http/, 'ws') + '/api/ws', protocols(ticket), { handshakeTimeout: OPEN_TIMEOUT_MS })
      socket.on('error', () => {}) // 'close' always follows
      socket.on('close', () => this.lost(helper))
      socket.on('message', data => { const text = wireFrameText(data); if (text !== null) this.channel.handleFrame(text) })
      socket.on('open', () => this.channel.attach({ send: text => socket.send(text) }))
      this.codeSha = endpoint.code_sha; this.home = endpoint.profile_id; this.instanceId = endpoint.instance_id
    } catch {
      this.lost(helper)
    }
  }

  private receive(event: HermesEvent) {
    if (event.type === 'gateway.ready' && !this.connected) {
      this.connected = true
      this.attempt = 0
      this.emit('state', 'connected')
    }
    this.emit('event', event)
  }

  private lost(helper: TicketHelper) {
    if (helper !== this.helper) return
    this.helper = undefined
    helper.close()
    this.channel.detach(hermesUnavailable())
    if (this.connected) {
      this.connected = false
      this.emit('state', 'disconnected')
    }
    if (!this.stopped) this.timer = setTimeout(() => void this.open(), Math.max(200, reconnectBackoffDelayMs(this.attempt++)))
  }
}

const protocols = (ticket: string) => ['hermes-gateway-v1', `hermes-gateway-ticket.${ticket}`]

/** The live link to the backend: opens it, notices when it is lost and gets it back. Knows nothing about React. */
import type { ClientEvent, ServerEvent } from '@workforce/protocol'

export interface LiveState {
  /** `waiting` lasts from losing the link until it works again, retries included. */
  link: 'connecting' | 'open' | 'waiting' | 'unpaired'
  /** The last thing the backend said about Hermes. Null until it has spoken. */
  hermes: 'connected' | 'disconnected' | null
}

interface Options {
  open: () => WebSocket
  /** A browser cannot see why a connection was refused, so ask. Must answer true when it cannot tell. */
  isPaired: () => Promise<boolean>
  /** The link works, or Hermes is back: anything on screen may be out of date. */
  onReady: () => void
  random?: () => number
}

const REMOVED = 4401
const LONGEST_WAIT_S = 30
const GIVE_UP_MS = 10_000
const TICK_MS = 15_000
/** A gap this long between two ticks means the device slept. Browsers slow the timers of a background tab to one a minute, no further. */
const SLEPT_MS = 90_000

export class LiveConnection {
  state: LiveState = { link: 'connecting', hermes: null }
  private readonly listeners = new Set<() => void>()
  private readonly eventListeners = new Set<(event: ServerEvent) => void>()
  /** Open conversations and how many parts of the page show each. */
  private readonly watched = new Map<string, { agentId: string; viewers: number }>()
  private socket: WebSocket | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  /** The current socket has spoken, so it can be used. */
  private answered = false
  private ticker: ReturnType<typeof setInterval> | undefined
  private lastTick = 0

  constructor(private readonly options: Options) {}

  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  readonly getState = () => this.state

  readonly onEvent = (listener: (event: ServerEvent) => void) => { this.eventListeners.add(listener); return () => { this.eventListeners.delete(listener) } }

  start() {
    this.lastTick = Date.now()
    this.ticker = setInterval(() => this.replaceAfterSleep(), TICK_MS)
    this.retryIn(0)
  }

  stop() { clearInterval(this.ticker); clearTimeout(this.timer); this.letGo() }

  /** Follow a conversation until the returned function is called. The backend answers every request with its full current state. */
  readonly watch = (agentId: string, id: string): (() => void) => {
    const entry = this.watched.get(id) ?? { agentId, viewers: 0 }
    entry.viewers++
    this.watched.set(id, entry)
    this.send({ type: 'watch', agentId, conversationId: id })
    let left = false
    return () => {
      if (left) return
      left = true
      if (--entry.viewers) return
      this.watched.delete(id)
      this.send({ type: 'unwatch', agentId, conversationId: id })
    }
  }

  /** The page is shown again or the network is back. */
  wake() { this.retryNow(); this.replaceAfterSleep() }

  /** Skip the wait, for example when the network returns. */
  retryNow() { if (this.state.link === 'waiting' && !this.socket) this.retryIn(0) }

  /** After sleep a socket can look open for minutes although the other side is gone. Replacing it is cheap, and loads what was missed. */
  private replaceAfterSleep() {
    const slept = Date.now() - this.lastTick > SLEPT_MS
    this.lastTick = Date.now()
    if (!slept || !this.answered) return
    this.letGo()
    this.connect()
  }

  /** 1, 2, 4 … 30 seconds, give or take a quarter. */
  waitMs(failures: number): number {
    return Math.min(LONGEST_WAIT_S, 2 ** (failures - 1)) * 1000 * (0.75 + (this.options.random ?? Math.random)() / 2)
  }

  private retryIn(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.connect(), ms)
  }

  private connect() {
    const socket = this.socket = this.options.open()
    this.timer = setTimeout(() => { this.letGo(); this.lost(false) }, GIVE_UP_MS)
    socket.onmessage = ({ data }) => {
      const event = parse(data)
      if (!event) return
      if (event.type === 'status') this.hear(event.hermes)
      for (const listener of this.eventListeners) try { listener(event) } catch (error) { console.error(error) }
    }
    socket.onclose = ({ code }) => {
      const { answered } = this
      this.letGo()
      clearTimeout(this.timer)
      if (code === REMOVED) this.set({ link: 'unpaired', hermes: null })
      else this.lost(answered)
    }
  }

  private hear(hermes: 'connected' | 'disconnected') {
    const missed = !this.answered || (hermes === 'connected' && this.state.hermes !== 'connected')
    if (!this.answered) { this.answered = true; this.failures = 0; clearTimeout(this.timer) }
    this.set({ link: 'open', hermes })
    if (!missed) return
    for (const [conversationId, { agentId }] of this.watched) this.send({ type: 'watch', agentId, conversationId })
    this.options.onReady()
  }

  /** Dropped while there is no link: everything watched is sent again once there is one. */
  private send(message: ClientEvent) { if (this.answered) this.socket?.send(JSON.stringify(message)) }

  private lost(answered: boolean) {
    this.set({ link: 'waiting', hermes: this.state.hermes })
    this.retryIn(this.waitMs(++this.failures))
    if (!answered) void this.options.isPaired().then(paired => {
      if (paired || this.state.link !== 'waiting') return
      clearTimeout(this.timer); this.letGo()
      this.set({ link: 'unpaired', hermes: null })
    })
  }

  private letGo() {
    const socket = this.socket
    this.socket = undefined
    this.answered = false
    if (!socket) return
    socket.onmessage = socket.onclose = null
    socket.close()
  }

  private set(next: LiveState) {
    if (next.link === this.state.link && next.hermes === this.state.hermes) return
    this.state = next
    for (const listener of this.listeners) listener()
  }
}

function parse(data: unknown): ServerEvent | undefined {
  try { return JSON.parse(String(data)) } catch { return undefined }
}

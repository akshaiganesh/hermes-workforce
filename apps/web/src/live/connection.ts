/** The live link to the backend: opens it, notices when it is lost and gets it back. Knows nothing about React. */
import type { ServerEvent } from '@workforce/protocol'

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

export class LiveConnection {
  state: LiveState = { link: 'connecting', hermes: null }
  private readonly listeners = new Set<() => void>()
  private socket: WebSocket | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0

  constructor(private readonly options: Options) {}

  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  readonly getState = () => this.state

  start() { this.retryIn(0) }

  stop() { clearTimeout(this.timer); this.letGo() }

  /** Skip the wait, for example when the network returns. */
  retryNow() { if (this.state.link === 'waiting' && !this.socket) this.retryIn(0) }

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
    let answered = false
    this.timer = setTimeout(() => { this.letGo(); this.lost(answered) }, GIVE_UP_MS)
    socket.onmessage = ({ data }) => {
      const event = parse(data)
      if (event?.type !== 'status') return
      const ready = event.hermes === 'connected' ? !answered || this.state.hermes !== 'connected' : !answered
      if (!answered) { answered = true; this.failures = 0; clearTimeout(this.timer) }
      this.set({ link: 'open', hermes: event.hermes })
      if (ready) this.options.onReady()
    }
    socket.onclose = ({ code }) => {
      this.letGo()
      clearTimeout(this.timer)
      if (code === REMOVED) this.set({ link: 'unpaired', hermes: null })
      else this.lost(answered)
    }
  }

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

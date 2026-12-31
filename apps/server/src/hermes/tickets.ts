/** Hermes's own local sign-in helper (`hermes gateway tickets --serve`). It hands out single-use tickets that
 *  expire in 30 seconds, so no Hermes credential is ever read or stored here. */
import { spawn, type ChildProcess } from 'node:child_process'
import readline from 'node:readline'
import { hermesUnavailable } from '../errors.ts'

export interface Endpoint { api_origin: string; instance_id: string; profile_id: string; code_sha?: string }
interface Waiter { resolve(ticket: string): void; reject(error: Error): void }

const TIMEOUT_MS = 15_000

export class TicketHelper {
  readonly endpoint: Promise<Endpoint>
  private readonly child: ChildProcess
  private readonly waiting = new Map<number, Waiter>()
  private next = 0
  private dead = false

  constructor(bin: string, private readonly timeoutMs = TIMEOUT_MS) {
    this.child = spawn(bin, ['gateway', 'tickets', '--serve'], { stdio: ['pipe', 'pipe', 'ignore'] })
    this.endpoint = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { reject(hermesUnavailable()); this.close() }, timeoutMs)
      const end = () => { clearTimeout(timer); reject(hermesUnavailable()); this.close() }
      this.child.once('error', end)
      this.child.once('exit', end)
      this.child.stdin!.on('error', end)
      readline.createInterface({ input: this.child.stdout! }).on('line', line => {
        let message: any
        try { message = JSON.parse(line) } catch { return }
        if (message.type === 'hello') { clearTimeout(timer); resolve(message.endpoint) }
        else if (message.type === 'error') end()
        else this.settle(message)
      })
    })
    this.endpoint.catch(() => {}) // callers await it; an unused rejection is not a crash
  }

  /** `interactive` opens the WebSocket for every agent; `native-http` pays for one HTTP request, as Main Hermes or a named agent. */
  async ticket(purpose: 'interactive' | 'native-http', profile?: string): Promise<string> {
    await this.endpoint
    if (this.dead) throw hermesUnavailable()
    const id = ++this.next
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(hermesUnavailable()) }, this.timeoutMs)
      this.waiting.set(id, {
        resolve: t => { clearTimeout(timer); resolve(t) },
        reject: e => { clearTimeout(timer); reject(e) },
      })
      this.child.stdin!.write(JSON.stringify({ id, purpose, ...(profile && { profile }) }) + '\n')
    })
  }

  private settle(message: { id: number; ok: boolean; ticket?: string }) {
    const waiter = this.waiting.get(message.id)
    this.waiting.delete(message.id)
    if (message.ok && message.ticket) waiter?.resolve(message.ticket)
    else waiter?.reject(hermesUnavailable())
  }

  close() {
    if (this.dead) return
    this.dead = true
    for (const waiter of this.waiting.values()) waiter.reject(hermesUnavailable())
    this.waiting.clear()
    this.child.kill()
  }
}

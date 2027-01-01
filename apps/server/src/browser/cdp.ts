/** The browser's remote control (Chrome DevTools Protocol) over the sandbox's socket file. */
import { EventEmitter } from 'node:events'
import { request } from 'node:http'
import WebSocket from 'ws'

const CALL_MS = 15_000

function address(socketPath: string): Promise<string> {
  return new Promise((done, fail) => {
    const req = request({ socketPath, path: '/json/version', headers: { host: '127.0.0.1:9222' }, timeout: 2000 }, res => { let body = ''; res.on('data', d => { body += d }); res.on('end', () => { try { done(new URL(JSON.parse(body).webSocketDebuggerUrl).pathname) } catch (error) { fail(error as Error) } }) })
    req.on('error', fail); req.on('timeout', () => req.destroy(new Error('no answer'))); req.end()
  })
}

export class Cdp extends EventEmitter<{ event: [method: string, params: any, session: string | undefined]; closed: [] }> {
  private next = 0
  private readonly waiting = new Map<number, { done: (v: any) => void; fail: (e: Error) => void; timer: NodeJS.Timeout }>()
  private constructor(private readonly ws: WebSocket) {
    super()
    ws.on('message', data => {
      const m = JSON.parse(String(data))
      if (m.id === undefined) { this.emit('event', m.method, m.params ?? {}, m.sessionId); return }
      const w = this.waiting.get(m.id); if (!w) return
      this.waiting.delete(m.id); clearTimeout(w.timer)
      if (m.error) w.fail(new Error(m.error.message)); else w.done(m.result ?? {})
    })
    ws.on('error', () => {}); ws.on('close', () => { for (const w of this.waiting.values()) { clearTimeout(w.timer); w.fail(new Error('The browser closed')) } this.waiting.clear(); this.emit('closed') })
  }
  /** The browser needs a moment after its start. */
  static async open(socketPath: string, withinMs = 15_000): Promise<Cdp> {
    for (const end = Date.now() + withinMs; ;) {
      try {
        const path = await address(socketPath)
        const ws = new WebSocket(`ws+unix://${socketPath}:${path}`, { headers: { host: '127.0.0.1:9222' }, perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 })
        await new Promise((done, fail) => { ws.once('open', done); ws.once('error', fail) })
        return new Cdp(ws)
      } catch (error) { if (Date.now() > end) throw error; await new Promise(r => setTimeout(r, 50)) }
    }
  }
  send<T = any>(method: string, params: object = {}, sessionId?: string, ms = CALL_MS): Promise<T> {
    const id = ++this.next
    return new Promise((done, fail) => {
      const timer = setTimeout(() => { this.waiting.delete(id); fail(new Error(`The browser did not answer (${method})`)) }, ms)
      this.waiting.set(id, { done, fail, timer }); this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }), error => { if (error) { clearTimeout(timer); this.waiting.delete(id); fail(error) } })
    })
  }
  close() { this.ws.close() }
}

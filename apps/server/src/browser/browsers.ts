/** Each specialist's own browser. One sandbox per agent, opened when it is needed and closed when it is idle.
 *  The guard sends an agent's wishes here; whatever needs the user becomes an ordinary request among the decisions. */
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import type { BrowserInput, BrowserState } from '@workforce/protocol'
import type { ActivityLog } from '../activity.ts'
import type { Decisions } from '../decisions.ts'
import { AppError } from '../errors.ts'
import type { Security } from '../security/monitor.ts'
import { Cdp } from './cdp.ts'
import { BrowserError, BrowserPage, type Ask, type View } from './page.ts'
import { BrowserSandbox, type Engine } from './sandbox.ts'

export interface Wish { agent: string; action: string; args: Record<string, unknown>; session?: string; task?: string }
export interface BrowsersOptions { engine: Engine | null; dir: string; /** Open at the same time. */ max?: number; idleMs?: number; askMs?: number; memoryMb?: number; stands?: Record<string, number> }
interface Open { agent: string; box: BrowserSandbox; cdp: Cdp; page: BrowserPage; usedAt: number; openedAt: number; /** The user holds it. */ user: boolean; busy: string | null; wish: Wish | null; url: string; title: string }

const PICTURES = 30, MAX_WISH = 64 * 1024
const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/

export class Browsers extends EventEmitter<{ changed: [] }> {
  private readonly open = new Map<string, Open>(); private readonly opening = new Map<string, Promise<Open>>()
  /** Until its files are written, the same agent's browser may not start again. */
  private readonly closing = new Map<string, Promise<void>>()
  private readonly line = new Map<string, Promise<unknown>>()
  private readonly asking = new Map<string, { agent: string; end: (yes: boolean) => void }>()
  private readonly o: Required<Omit<BrowsersOptions, 'stands'>> & Pick<BrowsersOptions, 'stands'>
  private door: { server: Server; path: string } | undefined
  private timer: NodeJS.Timeout | undefined
  /** Counts the stops. A browser that was still starting when everything was stopped is closed again. */
  private stops = 0

  constructor(private readonly decisions: Decisions, private readonly activity: ActivityLog, private readonly security: Security, options: BrowsersOptions) {
    super(); this.o = { max: 3, idleMs: 5 * 60_000, askMs: 4 * 60_000, memoryMb: 1024, ...options }
  }
  get engine() { return this.o.engine?.name ?? null }
  start() { this.timer = setInterval(() => { for (const b of this.open.values()) if (!b.user && !b.busy && Date.now() - b.usedAt > this.o.idleMs) this.close(b.agent) }, 30_000).unref() }

  // ---- The guard's side ---------------------------------------------------------------------------------------------------

  /** Listens on a socket file inside Hermes's home that only this user can open. */
  async openDoor(path: string): Promise<void> {
    if (this.door?.path === path && existsSync(path)) return
    this.door?.server.close(); rmSync(path, { force: true })
    const server = createServer((req, res) => {
      const answer = (status: number, body: object) => { if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
      let body = ''; req.on('data', d => { body += d; if (body.length > MAX_WISH) req.destroy() })
      req.on('end', () => void Promise.resolve().then(() => this.act(JSON.parse(body))).then(view => answer(200, view), error => answer(200, { error: error instanceof BrowserError || error instanceof AppError ? error.message : 'The browser failed. Open the page again.' })))
    })
    server.requestTimeout = 0; server.timeout = 0
    await new Promise<void>((done, fail) => server.once('error', fail).listen(path, done)); chmodSync(path, 0o600)
    this.door = { server, path }
  }

  /** One step of an agent in its own browser. Its steps run one after another. */
  act(wish: Wish): Promise<View | { saved: string }> {
    if (typeof wish?.agent !== 'string' || !NAME.test(wish.agent)) throw new BrowserError('This agent has no browser')
    const before = this.line.get(wish.agent) ?? Promise.resolve(), now = before.catch(() => {}).then(() => this.step(wish))
    this.line.set(wish.agent, now); return now
  }
  private async step(wish: Wish): Promise<View | { saved: string }> {
    await this.allowed(wish.agent)
    for (const end = Date.now() + this.o.askMs; this.open.get(wish.agent)?.user; await new Promise(r => setTimeout(r, 250))) if (Date.now() > end) throw new BrowserError('The user is using this browser. Go on with something else, or stop here.')
    const b = await this.ready(wish.agent), { action, args = {} } = wish, n = Number(args.number)
    b.busy = action; b.wish = wish; b.usedAt = Date.now(); this.emit('changed')
    try {
      const view = action === 'open' ? await b.page.go(String(args.url ?? '')) : action === 'read' ? await b.page.view(Number(args.part) || 0) : action === 'click' ? await b.page.click(n)
        : action === 'type' ? await b.page.type(n, String(args.text ?? ''), args.enter === true) : action === 'scroll' ? await b.page.scroll(args.up !== true) : action === 'back' ? await b.page.back()
        : action === 'screenshot' ? { saved: await this.keep(b) } : null
      if (!view) throw new BrowserError('Actions are open, read, click, type, scroll, back and screenshot')
      Object.assign(b, await b.page.where().catch(() => ({})))
      if (action === 'open') this.activity.add({ key: `browser:${randomUUID()}`, kind: 'browser.opened', text: `Opened ${b.url}`, ...this.place(wish) })
      return view
    } catch (error) {
      if (b.page.closed) this.close(wish.agent)
      throw error
    } finally { b.busy = null; b.usedAt = Date.now(); this.emit('changed') }
  }
  private async allowed(agent: string) {
    await this.security.require(); this.security.requireAgents([agent], 'specialists')
    if (!this.security.members().find(m => m.id === agent)?.web) throw new BrowserError(`${agent} has no web access`)
  }
  private place(w: Wish | null) { return { agentId: w?.agent ?? null, conversationId: w?.task ? null : w?.session ?? null, taskId: w?.task || null } }

  private ready(agent: string): Promise<Open> {
    const now = this.open.get(agent)
    if (now && !now.page.closed && now.box.running) return Promise.resolve(now)
    if (now) this.close(agent)
    let p = this.opening.get(agent)
    if (!p) this.opening.set(agent, p = this.launch(agent).finally(() => this.opening.delete(agent)))
    return p
  }
  private async launch(agent: string): Promise<Open> {
    const { engine } = this.o, stops = this.stops
    if (!engine) throw new BrowserError('There is no browser on this computer that the workforce can use')
    if (this.open.size + this.opening.size > this.o.max) { // including this one
      const idle = [...this.open.values()].filter(b => !b.busy && !b.user).sort((a, b) => a.usedAt - b.usedAt)[0]
      if (!idle) throw new BrowserError(`${this.o.max} browsers are in use, which is the limit. Try again in a minute.`)
      this.close(idle.agent)
    }
    await this.closing.get(agent)
    const box = new BrowserSandbox({ engine, profile: join(this.o.dir, agent, 'profile'), memoryMb: this.o.memoryMb, stands: this.o.stands })
    try {
      await box.start()
      const cdp = await Cdp.open(box.control), page = await BrowserPage.open(cdp, { ask: ask => this.ask(agent, ask), readOnly: engine.name === 'obscura' })
      if (stops !== this.stops) throw new BrowserError('The workforce was stopped')
      const b: Open = { agent, box, cdp, page, usedAt: Date.now(), openedAt: Date.now(), user: false, busy: null, wish: null, url: '', title: '' }
      cdp.on('closed', () => { if (this.open.get(agent) === b) this.close(agent) })
      this.open.set(agent, b); this.emit('changed'); return b
    } catch (error) { box.stop(); throw error instanceof BrowserError ? error : new BrowserError('The browser did not start') }
  }

  /** An ordinary approval in the app. It ends with the browser, with a stop, or when nobody answers. */
  private ask(agent: string, ask: Ask): Promise<boolean> {
    const wish = this.open.get(agent)?.wish ?? null, id = `browser:${randomUUID()}`, expiresAt = Date.now() + this.o.askMs
    return new Promise(done => {
      const end = (yes: boolean) => { if (!this.asking.delete(id)) return; clearTimeout(timer); done(yes) }
      const timer = setTimeout(() => { end(false); this.decisions.settle(id) }, this.o.askMs)
      this.asking.set(id, { agent, end: yes => { end(yes); this.decisions.settle(id) } })
      try {
        this.decisions.add({ id, kind: 'approval', ...this.place(wish), agentId: agent, groupId: null, action: ask.what, reason: `On ${ask.title || 'a page'} (${ask.url.slice(0, 300)})`, why: '', details: { approval_kind: `browser_${ask.kind}`, page: ask.url, title: ask.title, fields: ask.fields }, choices: ['once', 'deny'], multiSelect: false, createdAt: Date.now(), expiresAt },
          async ({ choice }) => {
            if (!this.asking.has(id)) return false
            if (choice === 'once') await this.allowed(agent)
            end(choice === 'once'); return true
          })
      } catch { end(false) } // a request that cannot be written down cannot be approved
    })
  }

  private async keep(b: Open): Promise<string> {
    const dir = join(this.o.dir, b.agent, 'pictures'), name = `${Date.now()}.jpg`, image = await b.page.screenshot()
    mkdirSync(dir, { recursive: true, mode: 0o700 }); writeFileSync(join(dir, name), image, { mode: 0o600 })
    for (const old of readdirSync(dir).sort().slice(0, -PICTURES)) rmSync(join(dir, old), { force: true })
    return name
  }

  // ---- The user's side ----------------------------------------------------------------------------------------------------

  list(): BrowserState[] {
    return this.security.members().filter(m => m.web).map(m => {
      const b = this.open.get(m.id), dir = join(this.o.dir, m.id)
      return { agentId: m.id, open: !!b, url: b?.url ?? '', title: b?.title ?? '', busy: b?.busy ?? null, yours: !!b?.user, openedAt: b?.openedAt ?? null, signedInData: existsSync(join(dir, 'profile')), pictures: existsSync(join(dir, 'pictures')) ? readdirSync(join(dir, 'pictures')).sort().reverse() : [] }
    })
  }
  private held(agent: string): Open { const b = this.open.get(agent); if (!b) throw new AppError('browser_closed', 409, 'This browser is not open.'); return b }
  async screen(agent: string): Promise<Buffer> { return this.held(agent).page.screenshot() }
  picture(agent: string, name: string): Buffer {
    const path = join(this.o.dir, agent, 'pictures', name)
    if (!NAME.test(agent) || !/^\d{1,20}\.jpg$/.test(name) || !existsSync(path)) throw new AppError('picture_not_found', 404, 'That picture does not exist.')
    return readFileSync(path)
  }
  /** The user takes the mouse, for example to sign in. The agent waits. What the user types is not written down anywhere. */
  async take(agent: string): Promise<void> {
    await this.allowed(agent)
    const b = await this.ready(agent)
    if (b.busy) { for (const a of [...this.asking.values()]) if (a.agent === agent) a.end(false); await this.line.get(agent)?.catch(() => {}) }
    b.user = true; b.usedAt = Date.now(); this.emit('changed')
  }
  async input(agent: string, input: BrowserInput): Promise<void> {
    const b = this.held(agent); if (!b.user) throw new AppError('browser_not_yours', 409, 'Take over this browser first.')
    try { await b.page.byUser(input) } catch (error) { throw new AppError('browser_failed', 409, error instanceof BrowserError ? error.message : 'The browser did not do that.') }
    b.usedAt = Date.now(); Object.assign(b, await b.page.where().catch(() => ({}))); this.emit('changed')
  }
  giveBack(agent: string) { const b = this.held(agent); b.page.handBack(); b.user = false; b.usedAt = Date.now(); this.emit('changed') }

  /** Ends the browser. Its cookies stay, so that a sign-in is not lost. */
  close(agent: string) {
    for (const a of [...this.asking.values()]) if (a.agent === agent) a.end(false)
    const b = this.open.get(agent); if (!b) return
    this.open.delete(agent); this.closing.set(agent, b.box.end().finally(() => this.closing.delete(agent))); this.emit('changed')
  }
  /** Cookies, saved pages and pictures too: signed out everywhere. */
  async forget(agent: string) { if (!NAME.test(agent)) return; this.close(agent); await this.closing.get(agent); rmSync(join(this.o.dir, agent), { recursive: true, force: true, maxRetries: 3 }); this.emit('changed') }
  stopAll() { this.stops++; for (const a of [...this.asking.values()]) a.end(false); for (const agent of [...this.open.keys()]) this.close(agent) }
  stop() { clearInterval(this.timer); this.stopAll(); if (this.door) { this.door.server.close(); rmSync(this.door.path, { force: true }); this.door = undefined } }
}

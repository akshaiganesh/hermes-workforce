/** What a bot can do with its browser, and the two locks on it: a look at the thing before the click, and a hold on what leaves the page. */
import type { Cdp } from './cdp.ts'
import { clickRisk, enterRisk, requestRisk, type Risk, type Thing } from './risk.ts'

export interface Ask extends Risk { url: string; title: string; fields: { name: string; value: string }[] }
export interface PageOptions { /** Waits for the user. */ ask: (ask: Ask) => Promise<boolean>; /** An engine that hides what a page sends cannot be trusted with clicks that send. */ readOnly?: boolean }
export interface View { url: string; title: string; text: string; /** More text than shown; ask for the next part. */ more: boolean; things: string[]; notes: string[] }

const TEXT = 8000, MAX_TYPED = 4000, NAV_MS = 20_000, CLICK_MS = 6000, SETTLE_MS = 250, APPROVED_MS = 15_000, MAX_TABS = 4
const WIDTH = 1280, HEIGHT = 800
export class BrowserError extends Error {}

/** Runs next to the page in a world of its own: the page cannot see or change it. It keeps the numbered things of the last look. */
const READER = String.raw`(() => {
  const ACTIVE = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=option],[role=combobox],[role=textbox],[role=searchbox],[role=switch],[contenteditable=""],[contenteditable=true],[onclick]'
  const short = (s, n = 120) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
  const byId = id => id ? id.split(/\s+/).map(i => document.getElementById(i)?.innerText ?? '').join(' ') : ''
  const nameOf = e => short(e.getAttribute('aria-label') || byId(e.getAttribute('aria-labelledby')) || (e.labels?.[0]?.innerText) || (/^(submit|button|reset)$/.test(e.type) && e.tagName === 'INPUT' ? e.value || e.type : '') || e.placeholder || (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName) ? '' : e.innerText) || e.title || e.querySelector?.('img[alt]')?.alt || e.querySelector?.('svg title')?.textContent || e.name || '')
  const all = e => [e.type, e.name, e.id, e.autocomplete, e.placeholder, e.getAttribute('aria-label'), e.labels?.[0]?.innerText].join(' ').toLowerCase()
  const secret = e => e.type === 'password' || /cc-|one-time-code|current-password|new-password/.test(e.autocomplete || '') || (e.tagName === 'INPUT' && /card.?(number|no\b)|\bcvv|\bcvc|security code|\botp\b|one.?time|verification code|\bpin\b|\biban\b|\bssn\b/.test(all(e)))
  const writes = e => e.isContentEditable || e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !/^(submit|button|reset|image|checkbox|radio|file|range|color|hidden)$/.test(e.type)) || ['textbox', 'searchbox'].includes(e.getAttribute('role'))
  const looks = e => e.type === 'search' || e.getAttribute('role') === 'searchbox' || /\b(search|find|filter|query|keywords?|suche|recherche|buscar)\b|\bq\b/.test(all(e))
  const fieldsOf = f => [...f.elements].filter(e => e.type !== 'hidden' && writes(e) || e.tagName === 'SELECT')
  const searchForm = f => { const w = fieldsOf(f).filter(writes); return !w.some(e => secret(e) || e.type === 'email' || e.type === 'tel' || e.tagName === 'TEXTAREA') && w.length <= 2 && (f.getAttribute('role') === 'search' || !!f.closest('[role=search]') || w.length > 0 && w.every(looks)) }
  const isSearch = e => writes(e) && !secret(e) && (e.form ? searchForm(e.form) : looks(e) && e.tagName !== 'TEXTAREA' && !e.isContentEditable)
  const formOf = f => f && { search: searchForm(f), password: fieldsOf(f).some(e => e.type === 'password'), payment: fieldsOf(f).some(e => /cc-|card.?number|cvv|cvc/.test(all(e))), to: f.action && typeof f.action === 'string' ? f.action : location.href, method: f.method || 'get',
    fields: fieldsOf(f).slice(0, 20).map(e => ({ name: nameOf(e) || e.name, type: e.type || e.tagName.toLowerCase(), value: secret(e) ? (e.value ? '(hidden)' : '') : short(e.value ?? e.innerText, 400), secret: secret(e) })) }
  const describe = e => ({ tag: e.tagName.toLowerCase(), role: e.getAttribute('role') || '', name: nameOf(e), type: e.type || '', href: typeof e.href === 'string' ? e.href : '', search: isSearch(e), secret: secret(e), editable: writes(e),
    submits: !!e.form && (e.tagName === 'BUTTON' && e.type === 'submit' || e.tagName === 'INPUT' && /^(submit|image)$/.test(e.type)), form: formOf(e.form ?? e.closest('form')) })
  const visible = e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 1 && b.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && !e.disabled }
  let known = []
  const line = (e, n) => { const d = describe(e), kind = d.role || (d.tag === 'a' ? 'link' : d.tag === 'input' ? d.type === 'submit' || d.type === 'button' ? 'button' : d.type : d.editable ? 'text field' : d.tag), v = d.secret ? '' : d.editable ? short(e.value ?? e.innerText, 80) : d.tag === 'select' ? short(e.selectedOptions?.[0]?.text, 60) : ['checkbox', 'radio'].includes(d.type) ? (e.checked ? 'on' : 'off') : ''
    return '[' + n + '] ' + kind + ' "' + d.name + '"' + (v ? ' = "' + v + '"' : '') + (d.tag === 'a' ? ' → ' + short(d.href, 200) : '') + (d.tag === 'select' ? ' choices: ' + [...e.options].slice(0, 20).map(o => short(o.text, 40)).join(' | ') : '') }
  const at = n => { const e = known[n - 1]; if (!e || !e.isConnected) throw new Error('gone'); return e }
  return {
    look(part, size) {
      const on = e => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight }, found = [...document.querySelectorAll(ACTIVE)].filter(visible), near = found.filter(on)
      known = [...near.slice(0, 70), ...found.filter(e => !on(e))].slice(0, 110)
      const text = (document.body?.innerText ?? '').replace(/\n{3,}/g, '\n\n')
      return { url: location.href, title: short(document.title, 200), text: text.slice(part * size, (part + 1) * size), more: text.length > (part + 1) * size, things: known.map((e, i) => line(e, i + 1)), frames: document.querySelectorAll('iframe').length }
    },
    /** Where a click would land, and on what. Something on top of the thing is judged, not the thing. */
    aim(n) {
      const e = at(n); e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      const b = [...e.getClientRects()].find(r => r.width > 0 && r.height > 0) ?? e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2, hit = document.elementFromPoint(x, y)
      if (!hit || !(e === hit || e.contains(hit) || hit.contains(e) || e.labels && [...e.labels].some(l => l.contains(hit)))) return { covered: hit ? describe(hit.closest(ACTIVE) ?? hit).name || hit.tagName.toLowerCase() : 'nothing' }
      const real = hit.closest(ACTIVE); return { x, y, thing: describe(real && e.contains(real) ? real : e) }
    },
    focus(n) { const e = at(n); e.scrollIntoView({ block: 'center', behavior: 'instant' }); e.focus(); if (document.activeElement !== e && !e.contains(document.activeElement)) throw new Error('no focus'); if (e.select) e.select(); else getSelection()?.selectAllChildren(e); return describe(e) },
    focused() { const e = document.activeElement; return e && e !== document.body ? describe(e) : null },
    choose(n, text) { const e = at(n), o = [...e.options].find(o => short(o.text) === short(text)) ?? [...e.options].find(o => o.text.toLowerCase().includes(text.toLowerCase())); if (!o) throw new Error('no such choice'); e.value = o.value; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); return short(o.text) },
  }
})()`

interface Tab { target: string; session: string; /** The reader in this tab's present page. */ world?: { frame: string; context: number; reader: string } }

export class BrowserPage {
  private tabs: Tab[] = []
  private written: string[] = []; private searched: string[] = []
  private approvedUntil = 0; private acting = false; private notes: string[] = []
  private held: Promise<unknown> = Promise.resolve()
  closed = false
  private constructor(private readonly cdp: Cdp, private readonly o: PageOptions) { cdp.on('event', (m, p, s) => void this.heard(m, p, s).catch(() => {})); cdp.on('closed', () => { this.closed = true }) }

  static async open(cdp: Cdp, o: PageOptions): Promise<BrowserPage> {
    const page = new BrowserPage(cdp, o)
    if (!o.readOnly) { // each new tab, frame and worker stops before its first step, until its requests are held too
      await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {})
      await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
    }
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
    if (o.readOnly) await page.adopt(targetId, (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId)
    for (const end = Date.now() + 5000; !page.tabs.some(t => t.target === targetId);) { if (Date.now() > end) throw new BrowserError('The browser opened no page'); await pause(10) }
    page.tabs = page.tabs.filter(t => t.target === targetId)
    return page
  }

  private get tab() { const t = this.tabs.at(-1); if (!t || this.closed) throw new BrowserError('The browser was closed'); return t }
  private send(method: string, params: object = {}, ms?: number) { return this.cdp.send(method, params, this.tab.session, ms) }

  private async adopt(target: string, session: string) {
    this.tabs.push({ target, session })
    await Promise.all([this.cdp.send('Page.enable', {}, session), this.cdp.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false }, session).catch(() => {})])
    while (this.tabs.length > MAX_TABS) await this.cdp.send('Target.closeTarget', { targetId: this.tabs.shift()!.target }).catch(() => {})
  }

  private async heard(method: string, p: any, session?: string) {
    if (method === 'Target.attachedToTarget') {
      const at = p.sessionId as string, kind = p.targetInfo.type as string
      const ready = [this.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] }, at)]
      if (kind === 'page' || kind === 'iframe') ready.push(this.cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, at), this.cdp.send('Network.enable', {}, at), this.cdp.send('Network.setBypassServiceWorker', { bypass: true }, at))
      const held = await Promise.allSettled(ready)
      if (held[0]!.status === 'rejected' && !['service_worker', 'shared_worker', 'worker'].includes(kind)) return // not held, so it stays stopped
      if (held[0]!.status === 'rejected') { await this.cdp.send('Target.closeTarget', { targetId: p.targetInfo.targetId }).catch(() => {}); return }
      if (kind === 'page') await this.adopt(p.targetInfo.targetId, at)
      await this.cdp.send('Runtime.runIfWaitingForDebugger', {}, at)
    } else if (method === 'Target.detachedFromTarget') this.tabs = this.tabs.filter(t => t.session !== p.sessionId)
    else if (method === 'Fetch.requestPaused') await this.leaving(p, session!)
    else if (method === 'Page.javascriptDialogOpening') {
      const yes = p.type === 'alert' || p.type === 'beforeunload' || p.type === 'confirm' && Date.now() < this.approvedUntil
      if (p.type !== 'beforeunload') this.notes.push(`The page asked "${String(p.message).slice(0, 200)}" and got the answer ${yes ? 'OK' : 'Cancel'}.`)
      await this.cdp.send('Page.handleJavaScriptDialog', { accept: yes }, session)
    }
  }

  /** Every request of the browser comes past here before it leaves. */
  private async leaving(p: any, session: string) {
    const go = () => this.cdp.send('Fetch.continueRequest', { requestId: p.requestId }, session).catch(() => {}), r = p.request
    const body = r.postData ?? (r.postDataEntries?.length ? r.postDataEntries.map((e: any) => Buffer.from(e.bytes ?? '', 'base64').toString()).join('') || undefined : undefined)
    const risk = requestRisk({ method: r.method, url: r.url, body, hasBody: !!r.hasPostData, page: p.resourceType === 'Document' }, this.written, this.searched)
    if (!risk || Date.now() < this.approvedUntil) return go()
    const refuse = () => this.cdp.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }, session).catch(() => {})
    // While the bot only reads or types, a page that sends the text on its own is simply not allowed to. After a click, the user decides.
    if (!this.acting) { this.notes.push(`Held back: the page tried on its own to ${risk.what[0]!.toLowerCase()}${risk.what.slice(1)}.`); return refuse() }
    const answer = this.held = this.held.catch(() => {}).then(async () => Date.now() < this.approvedUntil || await this.approve(risk, r.url, body ? [{ name: 'What is sent', value: body.slice(0, 1500) }] : []))
    await (await answer ? go() : refuse())
  }
  private async approve(risk: Risk, url: string, fields: Ask['fields']): Promise<boolean> {
    const title = await this.read<string>('document.title').catch(() => '')
    if (!await this.o.ask({ ...risk, url, title, fields })) { this.notes.push('The user did not approve this step, so it did not happen. Do not try it another way.'); return false }
    this.approvedUntil = Date.now() + APPROVED_MS
    return true
  }

  private async read<T>(expression: string): Promise<T> { const r = await this.send('Runtime.evaluate', { expression, returnByValue: true }); return r.result?.value as T }
  /** One call to the reader in the page that is shown now. */
  private async reader<T>(name: string, ...args: unknown[]): Promise<T> {
    const tab = this.tab, frame = (await this.send('Page.getFrameTree')).frameTree.frame, id = `${frame.id}:${frame.loaderId}`
    for (let again = false; ; again = true) {
      if (!tab.world || tab.world.frame !== id || again) {
        const { executionContextId } = await this.send('Page.createIsolatedWorld', { frameId: frame.id, worldName: 'workforce' })
        const made = await this.send('Runtime.evaluate', { expression: READER, contextId: executionContextId })
        if (!made.result?.objectId) throw new BrowserError('This page could not be read')
        tab.world = { frame: id, context: executionContextId, reader: made.result.objectId }
      }
      const r = await this.send('Runtime.callFunctionOn', { functionDeclaration: 'function(name, args) { return this[name](...args) }', objectId: tab.world.reader, arguments: [{ value: name }, { value: args }], returnByValue: true }).catch(error => { if (again) throw error })
      if (!r) continue
      if (r.exceptionDetails) { const why = String(r.exceptionDetails.exception?.description ?? ''); throw new BrowserError(/gone/.test(why) ? 'That number is not on the page any more. Read the page again.' : /no such choice/.test(why) ? 'There is no such choice in this list.' : /no focus/.test(why) ? 'That cannot be typed into.' : 'The page could not be used') }
      return r.result.value as T
    }
  }

  async view(part = 0): Promise<View> {
    const { frames, ...v } = await this.reader<View & { frames: number }>('look', Math.max(0, Math.floor(part) || 0), TEXT), notes = this.notes.splice(0)
    if (frames && v.text.length < 200) notes.push('Parts of this page are in frames that cannot be read here.')
    return { ...v, notes }
  }
  /** Ready when loaded and quiet for a moment. A page that never becomes quiet is used as it is. */
  private async settle(ms = NAV_MS) {
    await pause(SETTLE_MS)
    for (const end = Date.now() + ms; Date.now() < end; await pause(100)) if (await this.read<string>('document.readyState').catch(() => '') === 'complete') break
    await pause(SETTLE_MS)
  }
  async go(url: string): Promise<View> {
    if (!/^https?:\/\//i.test(url)) throw new BrowserError('Only http and https addresses can be opened')
    this.written = []; this.searched = []; this.approvedUntil = 0
    const r = await this.send('Page.navigate', { url }, NAV_MS)
    if (r.errorText) throw new BrowserError(/403|TUNNEL|PROXY|EMPTY_RESPONSE|CONNECTION_(CLOSED|RESET)/i.test(r.errorText) ? 'This address is not on the public internet, or the site did not answer' : `The page did not open (${String(r.errorText).replace('net::', '')})`)
    await this.settle(); return this.view()
  }
  async back(): Promise<View> {
    if (this.tabs.length > 1) { await this.cdp.send('Target.closeTarget', { targetId: this.tabs.pop()!.target }).catch(() => {}); return this.view() }
    const h = await this.send('Page.getNavigationHistory'), to = h.entries[h.currentIndex - 1]
    if (!to || to.url === 'about:blank') throw new BrowserError('There is no earlier page')
    await this.send('Page.navigateToHistoryEntry', { entryId: to.id }); await this.settle(); return this.view()
  }
  async scroll(down = true): Promise<View> {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: WIDTH / 2, y: HEIGHT / 2, deltaX: 0, deltaY: (down ? 1 : -1) * HEIGHT * 0.85 }); await pause(SETTLE_MS * 1.5); return this.view()
  }
  async click(n: number): Promise<View> {
    this.canAct()
    let aim = await this.reader<{ covered?: string; x: number; y: number; thing: Thing }>('aim', n)
    if (aim.covered) throw new BrowserError(`Something lies on top of it: "${aim.covered}". Close that first.`)
    const risk = clickRisk(aim.thing, this.written.length > 0)
    if (risk) {
      const url = await this.read<string>('location.href'), before = JSON.stringify(aim.thing)
      if (!await this.approve(risk, url, this.shown(aim.thing))) return this.view()
      aim = await this.reader('aim', n) // the user said yes to what was there then, so it must still be that
      if (aim.covered || JSON.stringify(aim.thing) !== before || await this.read<string>('location.href') !== url) { this.approvedUntil = 0; throw new BrowserError('The page changed while the user was deciding, so nothing was clicked. Read it again.') }
    }
    return this.act(async () => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x: aim.x, y: aim.y, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }) }) }, !!risk)
  }
  async type(n: number, text: string, enter = false): Promise<View> {
    this.canAct()
    if (text.length > MAX_TYPED) throw new BrowserError(`At most ${MAX_TYPED} characters`)
    const kind = (await this.reader<{ thing?: Thing }>('aim', n)).thing
    if (kind?.tag === 'select') { await this.reader('choose', n, text); await pause(SETTLE_MS); return this.view() }
    const t = await this.reader<Thing>('focus', n)
    if (t.secret) throw new BrowserError('Passwords, codes and card numbers are typed by the user only. Ask the user to take over this browser.')
    if (!t.editable) throw new BrowserError('That cannot be typed into.')
    const search = t.search && text.length <= 200; (search ? this.searched : this.written).push(text)
    await this.send('Input.insertText', { text }); await pause(150)
    return enter ? this.enter(search) : this.view()
  }
  private async enter(search: boolean): Promise<View> {
    const t = await this.reader<Thing | null>('focused'); if (!t) return this.view()
    const risk = enterRisk({ ...t, search: t.search && search }), before = JSON.stringify(t)
    if (risk) {
      if (!await this.approve(risk, await this.read('location.href'), this.shown(t))) return this.view()
      if (JSON.stringify(await this.reader('focused')) !== before) { this.approvedUntil = 0; throw new BrowserError('The page changed while the user was deciding, so nothing was sent. Read it again.') }
    }
    return this.act(() => this.key('Enter'), !!risk)
  }
  private async key(key: string) { const k = KEYS[key]; if (!k) throw new BrowserError('This key is not supported'); for (const type of ['keyDown', 'keyUp']) await this.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: k, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }) }
  /** Requests that follow belong to this step for as long as it takes to settle. */
  private async act(step: () => Promise<unknown>, approved: boolean): Promise<View> {
    this.acting = true
    try { await step(); await pause(SETTLE_MS); await this.held.catch(() => {}); await this.settle(CLICK_MS) } finally { this.acting = false }
    if (approved) { this.written = []; this.approvedUntil = 0 }
    return this.view()
  }
  private shown(t: Thing) { return t.form?.fields.filter(f => f.value).map(f => ({ name: f.name || f.type, value: f.value })) ?? this.written.map(value => ({ name: 'Written on this page', value })) }
  private canAct() { if (this.o.readOnly) throw new BrowserError('This browser can only open and read pages') }

  async screenshot(): Promise<Buffer> { return Buffer.from((await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).data, 'base64') }
  async where() { return { url: await this.read<string>('location.href'), title: await this.read<string>('document.title') } }

  /** The user's own hands. Nothing is asked: the user is doing it. */
  async byUser(input: { kind: 'click'; x: number; y: number } | { kind: 'text'; text: string } | { kind: 'key'; key: string } | { kind: 'scroll'; down: boolean } | { kind: 'open'; url: string }) {
    this.approvedUntil = Date.now() + 60_000
    if (input.kind === 'click') for (const type of ['mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x: input.x * WIDTH, y: input.y * HEIGHT, button: 'left', clickCount: 1 })
    else if (input.kind === 'text') await this.send('Input.insertText', { text: input.text })
    else if (input.kind === 'key') await this.key(input.key)
    else if (input.kind === 'scroll') await this.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: WIDTH / 2, y: HEIGHT / 2, deltaX: 0, deltaY: (input.down ? 1 : -1) * 500 })
    else { if (!/^https?:\/\//i.test(input.url)) throw new BrowserError('Only http and https addresses can be opened'); await this.send('Page.navigate', { url: input.url }, NAV_MS) }
  }
  /** The bot goes on. What the user typed is not remembered, and the user's say-so ends. */
  handBack() { this.approvedUntil = 0; this.written = []; this.searched = [] }
}
const KEYS: Record<string, number> = { Enter: 13, Tab: 9, Backspace: 8, Escape: 27, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Delete: 46 }
const pause = (ms: number) => new Promise<void>(done => setTimeout(done, ms))

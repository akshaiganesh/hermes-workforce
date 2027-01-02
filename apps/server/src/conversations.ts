/** Direct conversations. Hermes stores them; this follows the ones in use so that streaming, decisions and recovery work.
 *  Nothing here must survive a restart: every field is rebuilt from Hermes. */
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChatModel, ConnectRequest, Conversation, ConversationEvent, ConversationState, LiveTurn, MessagePage, ModelSwitch } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import type { Agents } from './agents.ts'
import type { Decisions } from './decisions.ts'
import { AppError } from './errors.ts'
import type { HermesConnection, HermesEvent } from './hermes/connection.ts'
import { homeOf, TEAM } from './security/files.ts'
import type { Security } from './security/monitor.ts'
import { NO_REPLY, ms, Opening, TextPosition, toConnect, toDecision, toEvent, toMessage, toModel } from './translate.ts'

interface Followed {
  agentId: string; id: string
  epoch: string; seq: number; generation: number; revision: number; subscription: string
  running: boolean; live: LiveTurn | null; text: TextPosition; opens: Opening; /** It did something since it last wrote: what follows is a new paragraph. */ paused: boolean; model: ChatModel | null; connect: ConnectRequest | null; queued: { requestId: string; text: string }[]
  lost: { requestId: string; text: string; admission: string; generation: number }[]
  decisions: Map<string, string> // Hermes prompt id → our decision id
  usedAt: number
  /** Set while (re)opening; events that arrive meanwhile wait in `held`. */
  opening: Promise<void> | null; held: HermesEvent[]
}
interface Events {
  event: [Followed, ConversationEvent]
  /** Something may have been missed: viewers must replace what they show. */
  reset: [Followed]
  changed: [agentId: string]
  /** Another place started or stopped keeping an agent busy. */
  elsewhere: []
  /** Reconnected, and every running reply is known again. */
  recovered: []
}

const CLIENT = { name: 'cluster' }
/** What Main Hermes has in a chat for the team on top of everything it has anyway: the task board and the team's knowledge. */
const FOR_THE_TEAM = ['kanban', 'workforce']
/** Hermes's name for the one chat of an agent in which other agents write to it. */
const BOT_CHAT = 'Bot Chat'
const CLOSED = "This chat was closed because the guard's records were reset. Start a new one."
const IDLE_MS = 10 * 60_000
/** Conversations started by a person at a local screen. Telegram and scheduled runs are left alone. */
const LOCAL_SOURCES = new Set(['gui', 'local'])

const reasonOf = (error: unknown) => (error as { data?: { reason?: string } }).data?.reason
/** Hermes wants the conversation opened again on this connection, or our turn number is out of date. */
const needsReopening = (error: unknown) => {
  const data = (error as { data?: { reason?: string; field?: string } }).data
  return ['resume_required', 'stale_generation', 'stale_revision', 'revision_conflict'].includes(data?.reason ?? '') || (data?.reason === 'permission_denied' && data.field === 'subscription')
}
/** Hermes holds a chat whose answer a crash cut off. It can be released, but then its next answer never comes (seen with Hermes 1.1.2), so this app does not offer that. */
const CUT_OFF = 'An answer was cut off here, so this chat cannot go on. Nothing was repeated. Start a new chat to continue.'
/** One agent writing to others, as a line for the timeline. */
const toAgents = (args: unknown) => { const { target = '', message = '' } = (args ?? {}) as Record<string, unknown>; return `Wrote to ${String(target)}: ${String(message).slice(0, 300)}` }
const notFound = () => new AppError('conversation_not_found', 404, 'That conversation does not exist.')

export class Conversations extends EventEmitter<Events> {
  private readonly followed = new Map<string, Followed>()
  /** How many browsers have each conversation open. */
  readonly viewers = new Map<string, number>()
  /** Agents working in a place this app does not show, such as Telegram. */
  private elsewhere = new Map<string, string>()
  /** Agent → its Bot Chat. These are always followed, so that the timeline shows what agents say to each other. */
  private readonly botChats = new Map<string, string>()
  /** Chat and model → Hermes's token for the question it asked before it switches. */
  private readonly asking = new Map<string, string>()
  private timers: NodeJS.Timeout[] = []

  constructor(private readonly hermes: HermesConnection, private readonly agents: Agents, private readonly decisions: Decisions, private readonly activity: ActivityLog, private readonly security: Security) {
    super()
    hermes.on('event', event => this.receive(event))
    hermes.on('state', state => { if (state === 'connected') void this.recover() })
  }

  start() {
    this.timers = [setInterval(() => void this.findRunning().catch(() => {}), 30_000), setInterval(() => void this.releaseIdle(), 60_000)]
    for (const timer of this.timers) timer.unref()
  }
  stop() { this.timers.forEach(clearInterval) }

  // ---- API ----------------------------------------------------------------------------------------------------------

  /** Open and closed conversations come from two Hermes lists; the first page joins them. */
  async list(agentId: string, { limit, before, search, archived }: { limit: number; before?: string; search?: string; archived?: boolean }): Promise<{ conversations: Conversation[]; older: string | null }> {
    await this.agents.require(agentId)
    if (archived) return this.archived(agentId, limit, Number(before) || 0)
    const paging = before ? { cursor: before } : {}
    const [open, stored] = await Promise.all([
      before ? { sessions: [] } : this.hermes.request<any>('session.list', { profile: agentId, scope: 'live', limit: 200 }),
      this.hermes.request<any>('session.list', { profile: agentId, scope: 'stored', picker: true, limit, ...(search ? { query: search } : {}), ...paging }),
    ])
    const rows = new Map<string, any>()
    for (const row of stored.sessions) rows.set(row.session_id, row)
    for (const row of open.sessions) if (!search || row.title.toLowerCase().includes(search.toLowerCase())) rows.set(row.session_id, { ...rows.get(row.session_id), ...row })
    const conversations = [...rows.values()].map(r => this.toConversation(agentId, r))
    conversations.sort((a, b) => Number(b.running) - Number(a.running) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    return { conversations, older: stored.next_cursor ?? null }
  }

  /** Hermes lists archived chats only over HTTP, by offset. */
  private async archived(agentId: string, limit: number, offset: number): Promise<{ conversations: Conversation[]; older: string | null }> {
    const { sessions, total } = await this.hermes.http<any>('GET', `/api/sessions?archived=only&order=recent&limit=${Math.min(limit, 100)}&offset=${offset}&profile=${encodeURIComponent(agentId)}`, undefined, agentId)
    const next = offset + sessions.length
    return { conversations: sessions.map((r: any) => ({ ...this.toConversation(agentId, { ...r, session_id: r.session_id ?? r.id }), archived: true })), older: sessions.length && next < total ? String(next) : null }
  }
  private toConversation(agentId: string, r: any): Conversation {
    return {
      id: r.session_id, agentId, title: r.title === BOT_CHAT ? '' : r.title || '', preview: r.last_reply || r.preview || '', running: !!r.running, messageCount: r.message_count ?? 0,
      updatedAt: ms(r.last_active_at ?? r.last_active ?? r.started_at), source: r.source ?? '', archived: false, workforce: this.security.isWorkforceChat(r.session_id),
    }
  }

  /** In a chat for the team (`workforce`) Main Hermes can also give work to specialists. Its own tools stay the same as in every
   *  chat; the guard checks the team's tasks. It is registered before anything is said, because Hermes cannot tell it from others. */
  async create(agentId: string, requestId: string, { workforce = false, model, ...about }: { title?: string; goal?: string; groupId?: string; workforce?: boolean; model?: ChatModel } = {}): Promise<ConversationState> {
    await this.agents.require(agentId)
    const { title } = about
    if (workforce && agentId !== TEAM.main) throw new AppError('not_the_leader', 400, 'Only the main Bot gives work to the team.')
    if (workforce) await this.security.require()
    // Never pass the title here: Hermes would return an existing conversation that has it instead of a new one.
    const { session_id: id } = await this.hermes.request<any>('session.create', { profile: agentId, source: 'gui', client: CLIENT, request_id: requestId, ...this.place(agentId), ...(model ? { model: model.id, provider: model.provider } : {}), ...(workforce ? { toolsets: await this.teamTools() } : {}) }, 45_000)
    if (workforce) this.security.addChat(agentId, id, about)
    if (title) await this.rename(agentId, id, requestId, title)
    this.emit('changed', agentId)
    return this.state(agentId, id)
  }

  /** Hermes adds the instruction files of a chat's working folder, by default the user's home. A specialist gets its own folder instead. */
  private place(agentId: string) { return this.security.members().some(m => m.id === agentId) ? { cwd: homeOf(this.hermes.home!, agentId), cwd_explicit: true } : {} }

  /** Opens the chat in which other agents write to this one, and makes it when there is none. Hermes finds it by its name; a long one goes on under a new id.
   *  Made here first, because one that Hermes makes for a first message would work in the user's home folder. */
  async botChat(agentId: string): Promise<ConversationState> {
    const main = agentId === TEAM.main, { sessions = [] } = await this.agents.require(agentId).then(() => this.hermes.request<any>('session.list', { profile: agentId, title: BOT_CHAT }))
    if (main) await this.security.require()
    const id: string = sessions[0]?.resolved_id ?? sessions[0]?.session_id ?? sessions[0]?.id
      ?? (await this.hermes.request<any>('session.create', { profile: agentId, source: 'gui', client: CLIENT, request_id: randomUUID(), title: BOT_CHAT, ...this.place(agentId), ...(main ? { toolsets: await this.teamTools() } : { follow_profile_config: true }) }, 45_000)).session_id
    if (main && !this.security.isWorkforceChat(id)) this.security.addChat(agentId, id, { botChat: true })
    const before = this.followed.get(this.botChats.get(agentId) ?? '')
    if (before && before.id !== id) before.usedAt = 0 // it went on under a new id
    this.botChats.set(agentId, id)
    return this.state(agentId, id)
  }
  /** Hermes lets agents write to each other once one of them is marked for it. */
  private botMode(): boolean { const { home } = this.hermes; return !!home && [TEAM.main, ...this.security.members().map(m => m.id)].some(a => { try { return readFileSync(join(homeOf(home, a), 'profile.yaml'), 'utf8').includes('hermes-bots') } catch { return false } }) }
  async followBotChats(): Promise<void> {
    if (!this.security.guarded() || !this.botMode()) return
    for (const agent of [TEAM.main, ...this.security.members().filter(m => m.active).map(m => m.id)]) await this.botChat(agent).catch(() => {})
  }

  /** Hermes takes a whole list of toolsets or none, so this names the ones Main Hermes has now and adds the team's. */
  async teamTools(): Promise<string[]> {
    const { toolsets } = await this.hermes.request<{ toolsets: { name: string; enabled: boolean }[] }>('toolsets.list')
    return [...new Set([...(toolsets ?? []).filter(t => t.enabled).map(t => t.name), ...FOR_THE_TEAM])]
  }

  async state(agentId: string, id: string): Promise<ConversationState> { return this.describe(await this.follow(agentId, id)) }

  describe(c: Followed): ConversationState {
    const mine = new Set(c.decisions.values())
    return { id: c.id, agentId: c.agentId, workforce: this.security.isWorkforceChat(c.id), readOnly: this.readOnly(c.id), running: c.running, live: c.live && { ...c.live, tools: [...c.live.tools] }, queued: c.queued, lost: c.lost.map(({ requestId, text }) => ({ requestId, text })), decisions: this.decisions.list().filter(d => mine.has(d.id)), model: c.model, connect: c.connect }
  }

  private readOnly(id: string): string | null { return this.security.chat(id) && !this.security.isWorkforceChat(id) ? CLOSED : null }

  async messages(agentId: string, id: string, { limit, before }: { limit: number; before?: string }): Promise<MessagePage> {
    await this.agents.require(agentId)
    const page = await this.hermes.request<any>('session.transcript', { profile: agentId, session_id: id, order: 'latest', limit, ...(before ? { cursor: before } : {}) }).catch(this.explain)
    return { messages: page.rows.flatMap((row: any, i: number) => toMessage(row, `${before ?? 'latest'}:${i}`) ?? []), older: page.next_cursor }
  }

  /** `requestId` makes this exactly-once: Hermes answers a repeat with the original admission. */
  async send(agentId: string, id: string, message: { requestId: string; text: string; images: { path: string; mime: string }[] }): Promise<void> {
    await this.security.requireChat(id)
    await this.act(agentId, id, c => { if (c.lost.length) throw new AppError('chat_cut_off', 409, CUT_OFF); return this.hermes.request('prompt.submit', {
      profile: agentId, session_id: id, text: message.text, input_id: message.requestId, ...(message.images.length ? { attachments: message.images } : {}),
    }) })
  }

  async interrupt(agentId: string, id: string): Promise<boolean> {
    return this.act(agentId, id, async c => {
      if (!c.running) return false
      await this.hermes.request('session.interrupt', { profile: agentId, session_id: id, execution_generation: c.generation })
      return true
    })
  }

  /** Replies being written now, and agents busy in a place this app does not show. */
  running(): { agentId: string; id: string }[] { return [...this.followed.values()].filter(c => c.running).map(({ agentId, id }) => ({ agentId, id })) }
  busyElsewhere(): Map<string, string> { return this.elsewhere }
  /** Stops Main Hermes in every workforce chat where it is working, and every specialist wherever it is answering. Groups are stopped by their own module. */
  async stopAll(): Promise<void> {
    await Promise.allSettled([TEAM.main, ...this.security.members().map(m => m.id)].map(async agent => {
      const { sessions = [] } = await this.hermes.request<any>('session.list', { profile: agent, scope: 'live', limit: 200, include_hidden: true }).catch(() => ({ sessions: [] }))
      const ids = new Set<string>([...sessions.filter((s: any) => s.running && !/bot_room|kanban/.test(s.source ?? '')).map((s: any) => s.session_id), ...this.running().filter(c => c.agentId === agent).map(c => c.id)])
      await Promise.allSettled([...ids].filter(id => agent !== TEAM.main || this.security.isWorkforceChat(id)).map(id => this.interrupt(agent, id)))
    }))
  }

  async update(agentId: string, id: string, requestId: string, change: { title?: string; archived?: boolean }): Promise<void> {
    if (change.title !== undefined) await this.rename(agentId, id, requestId, change.title)
    if (change.archived !== undefined) await this.mutate(agentId, id, `${requestId}-archive`, 'archive', { archived: change.archived })
    this.emit('changed', agentId)
  }

  /** `whole`: it concerns the history itself, so Hermes also wants to know which answer was the last one. */
  private mutate(agentId: string, id: string, requestId: string, operation: string, payload: object, whole = false): Promise<any> {
    return this.act(agentId, id, async () => {
      const { revision, execution_generation } = await this.hermes.request<any>('session.resume', { profile: agentId, session_id: id, omit_messages: true })
      return this.hermes.request<any>('session.mutate', { profile: agentId, session_id: id, request_id: requestId, expected_revision: revision, ...(whole ? { expected_generation: execution_generation } : {}), operation, payload }, 60_000)
    })
  }

  /** Titles are unique per agent in Hermes, and a new claim can take one away from an empty conversation. So find a free one first. */
  private async rename(agentId: string, id: string, requestId: string, wanted: string): Promise<void> {
    const { conversations } = await this.list(agentId, { limit: 200, search: wanted })
    const taken = new Map(conversations.map(c => [c.title.toLowerCase(), c.id]))
    for (let n = 1; n <= 200; n++) {
      const title = n === 1 ? wanted : `${wanted} (${n})`
      const holder = taken.get(title.toLowerCase())
      if (holder === id) return
      if (holder !== undefined) continue
      try { return await this.mutate(agentId, id, `${requestId}-title-${n}`, 'rename', { title }) } catch (error) {
        if (!/title/i.test(`${reasonOf(error)} ${(error as Error).message}`)) throw error // held by an archived conversation: try the next
      }
    }
    throw new AppError('title_taken', 409, 'That title is already used many times. Choose another.')
  }

  /** Another model for this chat alone. Hermes may ask first, and then wants its own question's token back with the yes. */
  async useModel(agentId: string, id: string, model: ChatModel, confirmed: boolean): Promise<ModelSwitch> {
    const about = `${id} ${model.provider} ${model.id}`, token = confirmed ? this.asking.get(about) : undefined
    this.asking.delete(about)
    const answer = await this.mutate(agentId, id, randomUUID(), 'model', { model: model.id, provider: model.provider, ...(token ? { confirm: token } : {}) }, true)
    if (answer.status === 'confirmation_required') {
      if (this.asking.size > 100) this.asking.clear()
      this.asking.set(about, answer.confirm)
      return { model, confirm: String(answer.confirm_message || 'This model can cost more.'), later: false }
    }
    this.setModel(await this.follow(agentId, id), model, true) // while it answers, Hermes says so only before the next message
    return { model, confirm: null, later: answer.status === 'deferred' }
  }

  /** Answers what an agent asked to connect or install. `needs`: the keys it asked for. They go to Hermes and are kept nowhere else. */
  async connect(agentId: string, id: string, request: string, { name, accept, needs }: { name?: string; accept: boolean; needs?: Record<string, string> }): Promise<void> {
    const c = await this.follow(agentId, id)
    if (c.connect?.id !== request) throw new AppError('request_over', 409, 'This request is already over.')
    const targets = c.connect.items.filter(i => i.state === 'waiting' && (name === undefined || i.name === name)).map(i => ({ name: i.name, status: accept ? 'approved' : 'skipped', ...(accept && needs ? { env: needs } : {}) }))
    await this.act(agentId, id, () => this.hermes.request('connection.respond', { profile: agentId, owner: { type: 'session', session_id: id }, op_id: request, result: { targets, ...(name === undefined ? { settled_by: 'continue' } : {}) } }, 60_000))
  }

  /** A second chat with the same history, to go another way from here. */
  async copy(agentId: string, id: string, requestId: string): Promise<ConversationState> {
    await this.agents.require(agentId)
    if (this.security.chat(id)) throw new AppError('team_chat', 409, 'A chat with the team cannot be copied.')
    const made = await this.mutate(agentId, id, requestId, 'branch', {}, true)
    this.emit('changed', agentId)
    return this.state(agentId, made.branched_session_id)
  }

  attach<T>(agentId: string, id: string, method: string, params: object): Promise<T> {
    return this.act(agentId, id, () => this.hermes.request<T>(method, { profile: agentId, session_id: id, ...params }, 60_000))
  }

  // ---- Following ------------------------------------------------------------------------------------------------------

  async follow(agentId: string, id: string): Promise<Followed> {
    let c = this.followed.get(id)
    if (c && c.agentId !== agentId) throw notFound()
    if (!c) {
      await this.agents.require(agentId)
      c = this.followed.get(id) ?? { agentId, id, epoch: '', seq: 0, generation: 0, revision: 0, subscription: '', running: false, live: null, text: new TextPosition(), opens: new Opening(), paused: false, model: null, connect: null, queued: [], lost: [], decisions: new Map(), usedAt: 0, opening: null, held: [] }
      this.followed.set(id, c)
      if (!c.opening) this.reopen(c)
    }
    c.usedAt = Date.now()
    try { await c.opening } catch (error) { return this.explain(error) }
    return c
  }

  /** Hermes requires each connection to open a conversation before using it, and refuses out-of-date turn numbers.
   *  Both are fixed by opening it again, so try that once. */
  private async act<T>(agentId: string, id: string, work: (c: Followed) => Promise<T>): Promise<T> {
    const c = await this.follow(agentId, id)
    try {
      return await work(c)
    } catch (error) {
      if (!needsReopening(error)) return this.explain(error)
      await this.reopen(c)
      return work(c).catch(this.explain)
    }
  }

  private readonly explain = (error: unknown): never => {
    const reason = reasonOf(error)
    if (reason === 'session_not_found' || reason === 'not_found' || reason === 'unknown_session') throw notFound()
    throw error
  }

  private reopen(c: Followed): Promise<void> {
    return c.opening ??= this.open(c).then(
      () => { c.opening = null; for (const event of c.held.splice(0)) this.advance(c, event) },
      error => { c.opening = null; c.held = []; this.followed.delete(c.id); throw error })
  }

  private async open(c: Followed): Promise<void> {
    const ref = { profile: c.agentId, session_id: c.id }
    const snapshot = await this.hermes.request<any>('session.resume', { ...ref, omit_messages: true })
    const known = c.epoch === snapshot.replay_epoch
    let missed = false
    // Replay what was missed. For a reply that began before we were here, replay from the start to recover its text.
    if (known ? snapshot.last_sequence > c.seq : snapshot.running) {
      const replay = await this.replay(ref, snapshot.replay_epoch, known ? c.seq : 0)
      missed = known && !replay
      if (!known || missed) { this.clear(c); c.seq = 0 }
      // Text already covered by the snapshot rebuilds our state quietly; anything newer is news.
      for (const event of replay ?? []) this.apply(c, event, (known && !missed) || event.seq! > snapshot.last_sequence)
    } else if (!known) c.seq = 0
    c.epoch = snapshot.replay_epoch
    c.subscription = snapshot.subscription_id
    // Hermes kept working while we replayed, so the replay can be newer than the snapshot. Then it is the better source.
    if (c.seq <= snapshot.last_sequence) {
      c.seq = snapshot.last_sequence
      c.generation = snapshot.execution_generation
      c.revision = snapshot.revision
      c.running = snapshot.running
      if (!c.running) c.live = null
      else c.live ??= { startedAt: ms(snapshot.turn_started_at), text: '', tools: [] }
      this.setQueue(c, snapshot.pending, true)
      this.setModel(c, toModel(snapshot.info), known)
      this.setConnect(c, toConnect(snapshot.pending_connection), known)
      const waiting = new Set<string>(snapshot.prompts.map((p: any) => p.prompt_id))
      for (const prompt of c.decisions.keys()) if (!waiting.has(prompt)) this.settle(c, prompt)
    }
    if (c.running) for (const prompt of snapshot.prompts) this.ask(c, prompt)
    if (!known || missed) this.emit('reset', c)
  }

  /** The missed events, or null when Hermes no longer has them. */
  private async replay(ref: object, epoch: string, after: number): Promise<HermesEvent[] | null> {
    const events: HermesEvent[] = []
    for (let page = 0; page < 50; page++) {
      const r = await this.hermes.request<any>('session.events.since', { ...ref, replay_epoch: epoch, last_sequence: after })
      if (r.snapshot_required) return null
      events.push(...r.events)
      if (!r.more || !r.events.length) return events
      after = r.events.at(-1).seq
    }
    return null
  }

  private receive(event: HermesEvent) {
    const c = event.session_id && this.followed.get(event.session_id)
    if (!c) return
    if (c.opening) c.held.push(event)
    else this.advance(c, event)
  }

  private advance(c: Followed, event: HermesEvent) {
    if (event.replay_epoch !== undefined && event.seq !== undefined) {
      if (event.replay_epoch === c.epoch && event.seq <= c.seq) return
      if (event.replay_epoch !== c.epoch || event.seq > c.seq + 1) { this.reopen(c).catch(() => {}); return }
    }
    this.apply(c, event, true)
  }

  private apply(c: Followed, event: HermesEvent, announce: boolean) {
    if (event.seq !== undefined) c.seq = event.seq
    if (event.execution_generation != null) c.generation = event.execution_generation
    const p = event.payload ?? {}
    if (event.type === 'session.info') {
      if (typeof p.revision === 'number') c.revision = p.revision
      if (Array.isArray(p.pending)) this.setQueue(c, p.pending, announce)
      this.setModel(c, toModel(p), announce)
    }
    if (event.type === 'connection.request' || event.type === 'connection.update' && p.op_id === c.connect?.id) this.setConnect(c, toConnect(event.type === 'connection.request' ? p : { display: { suggested: c.connect?.suggested }, ...p }), announce)
    if (p.prompt_id && /^(approval|clarify)\./.test(event.type)) {
      if (event.type.endsWith('.request')) { if (announce) this.ask(c, p) }
      else this.settle(c, p.prompt_id)
    }
    const change = toEvent(event)
    if (!change) return
    if (change.kind === 'turn.started') { c.running = true; c.live = { startedAt: Date.now(), text: '', tools: [] }; c.text = new TextPosition(); c.opens = new Opening(); c.paused = false }
    if (change.kind === 'text') {
      change.text = c.opens.take(c.text.take(p))
      if (!change.text) return
      if (c.live) { if (c.paused && c.live.text.trim() && !/^\s*\n/.test(change.text)) change.text = `\n\n${change.text}`; c.paused = false; c.live.text += change.text }
    }
    if (change.kind === 'tool.started') { c.paused = true; c.live?.tools.push(change.tool) }
    if (change.kind === 'tool.finished' && announce) { const { command } = (c.live?.tools.find(t => t.id === change.id)?.args ?? {}) as { command?: unknown }; this.decisions.ran(c.id, typeof command === 'string' ? command : null, change.ok) }
    if (change.kind === 'turn.finished') { this.clear(c); c.usedAt = Date.now() }
    if (!announce) return
    this.record(c, event, change)
    this.emit('event', c, change)
    if (change.kind === 'turn.started' || change.kind === 'turn.finished') this.emit('changed', c.agentId)
  }

  private clear(c: Followed) {
    c.running = false; c.live = null
    for (const prompt of [...c.decisions.keys()]) this.settle(c, prompt)
  }

  private setQueue(c: Followed, pending: any[], announce: boolean) {
    const before = JSON.stringify([c.queued, c.lost])
    c.queued = pending.filter(p => p.status === 'queued' && p.display_kind !== 'hidden').map(p => ({ requestId: p.input_id, text: p.text }))
    c.lost = pending.filter(p => p.status === 'unknown').map(p => ({ requestId: p.input_id, text: p.display_kind === 'hidden' ? '' : p.text, admission: p.admission_id, generation: p.execution_generation }))
    if (announce && JSON.stringify([c.queued, c.lost]) !== before) this.emit('event', c, { kind: 'queue', queued: c.queued, lost: c.lost.map(({ requestId, text }) => ({ requestId, text })) })
  }

  private setModel(c: Followed, model: ChatModel | null, announce: boolean) {
    if (!model || model.id === c.model?.id && model.provider === c.model.provider) return
    c.model = model
    if (announce) this.emit('event', c, { kind: 'model', model })
  }
  private setConnect(c: Followed, connect: ConnectRequest | null, announce: boolean) {
    if (JSON.stringify(connect) === JSON.stringify(c.connect)) return
    c.connect = connect
    if (announce) this.emit('event', c, { kind: 'connect', connect })
  }

  private ask(c: Followed, prompt: any) {
    const decision = toDecision(prompt, { agentId: c.agentId, conversationId: c.id })
    c.decisions.set(prompt.prompt_id, decision.id)
    const ref = { profile: c.agentId, session_id: c.id, prompt_id: prompt.prompt_id, execution_generation: prompt.execution_generation }
    this.decisions.add(decision, async ({ choice, answer }) => {
      if (choice !== 'deny') await this.security.requireChat(c.id)
      try {
        const { status } = decision.kind === 'approval'
          ? await this.hermes.request<any>('approval.respond', { ...ref, choice })
          : await this.hermes.request<any>('clarify.respond', { ...ref, answer })
        return status === 'resolved'
      } catch (error) {
        if (/prompt|generation/.test(reasonOf(error) ?? '')) return false
        throw error
      }
    })
  }

  private settle(c: Followed, prompt: string) {
    const id = c.decisions.get(prompt)
    c.decisions.delete(prompt)
    if (id) this.decisions.settle(id)
  }

  private record(c: Followed, event: HermesEvent, change: ConversationEvent) {
    if (event.payload?.text === NO_REPLY) return
    const text = change.kind === 'turn.started' ? change.text && `Started on: ${change.text}`
      : change.kind === 'tool.started' && change.tool.name === 'message_agent' ? toAgents(change.tool.args)
      : change.kind === 'tool.started' ? `Used ${change.tool.name}${change.tool.summary && `: ${change.tool.summary}`}`
      : change.kind === 'delegation.started' ? `Delegated: ${change.goal}`
      : change.kind === 'delegation.finished' ? `Helper finished (${change.status}): ${change.summary}`
      : change.kind === 'turn.finished' ? { completed: 'Finished', interrupted: 'Stopped', failed: 'Failed' }[change.outcome] + (change.text ? `: ${change.text.slice(0, 200)}` : '')
      : null
    if (text) this.activity.add({ key: `session:${event.replay_epoch}:${event.seq}`, kind: change.kind, text, agentId: c.agentId, conversationId: c.id })
  }

  // ---- Upkeep -----------------------------------------------------------------------------------------------------------

  private async recover() {
    for (const c of [...this.followed.values()]) await this.reopen(c).catch(() => {})
    await this.findRunning().then(() => this.emit('recovered'), () => {})
  }

  /** Follow replies already running, so their approvals show up even if nobody has the conversation open. */
  private async findRunning() {
    const elsewhere = new Map<string, string>()
    for (const agent of await this.agents.list()) {
      const { sessions } = await this.hermes.request<any>('session.list', { profile: agent.id, scope: 'live', limit: 200 })
      const other = sessions.find((s: any) => s.running && !LOCAL_SOURCES.has(s.source) && !/bot_room|kanban|cron/.test(s.source ?? ''))
      if (other) elsewhere.set(agent.id, other.source ?? '')
      for (const s of sessions) if (s.running && LOCAL_SOURCES.has(s.source) && !this.followed.has(s.session_id)) await this.follow(agent.id, s.session_id).catch(() => {})
    }
    await this.followBotChats()
    const same = JSON.stringify([...elsewhere]) === JSON.stringify([...this.elsewhere]); this.elsewhere = elsewhere
    if (!same) this.emit('elsewhere')
  }

  private async releaseIdle() {
    for (const c of [...this.followed.values()]) {
      if (c.running || c.opening || this.botChats.get(c.agentId) === c.id || this.viewers.get(c.id) || Date.now() - c.usedAt < IDLE_MS) continue
      this.followed.delete(c.id)
      await this.hermes.request('session.detach', { profile: c.agentId, session_id: c.id, subscription_id: c.subscription }).catch(() => {})
    }
  }
}

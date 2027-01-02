/** One conversation on screen, kept current by the live link. Knows nothing about React.
 *  The backend sends the full state first and again whenever something may have been missed. That state replaces everything here,
 *  and events only ever add to it, so text is neither lost nor doubled. */
import type { ConversationEvent, ConversationState, LiveTurn, ServerEvent } from '@workforce/protocol'

export interface Feed {
  onEvent(listener: (event: ServerEvent) => void): () => void
  watch(agentId: string, id: string): () => void
}
export interface OpenedConversation {
  state: ConversationState | null; error: { code: string; message: string } | null
  /** The message being answered, until the stored history has it. */
  asked: string | null
  /** The model's thinking in this turn, if it sends any. Not kept anywhere. */
  thinking: string
  /** How each tool of this turn ended, by its id. */
  ended: Record<string, { ok: boolean; result: string }>
  /** Short lines about this turn, such as a helper that finished. */
  notes: string[]
  /** A finished answer that the stored history does not show yet. */
  finishing: LiveTurn | null
  /** Why the last turn failed. */
  failure: string | null
}
const NOTHING: Omit<OpenedConversation, 'state' | 'error'> = { asked: null, thinking: '', ended: {}, notes: [], finishing: null, failure: null }

interface Options {
  /** The stored messages changed: load them again. Resolves once they are on screen. */
  reloadMessages: () => Promise<unknown>
  nextFrame?: (draw: () => void) => void
}

export class OpenConversation {
  private latest: OpenedConversation = { state: null, error: null, ...NOTHING }
  private shown = this.latest
  /** False until the backend has answered: that answer already contains everything before it. */
  private started = false
  private drawing = false
  private readonly listeners = new Set<() => void>()
  private leave: (() => void) | undefined

  constructor(private readonly feed: Feed, private readonly agentId: string, private readonly id: string, private readonly options: Options) {}

  /** Follows the conversation while at least one listener is present. */
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) {
      this.started = false
      const quiet = this.feed.onEvent(event => this.receive(event)), unwatch = this.feed.watch(this.agentId, this.id)
      this.leave = () => { quiet(); unwatch() }
    }
    return () => { if (this.listeners.delete(listener) && !this.listeners.size) this.leave?.() }
  }

  readonly getSnapshot = () => this.shown

  private receive(event: ServerEvent) {
    if (event.type === 'conversation.state' && event.state.id === this.id) {
      this.started = true
      this.set({ ...NOTHING, state: event.state, error: null })
      void this.options.reloadMessages()
      return
    }
    if (event.type === 'error' && event.conversationId === this.id) return this.set({ ...this.latest, error: { code: event.code, message: event.message } })
    const { state } = this.latest
    if (!this.started || !state) return
    if (event.type === 'conversation.event' && event.conversationId === this.id) {
      this.set({ ...this.latest, ...around(this.latest, event.event), state: applyEvent(state, event.event), error: null })
      if (event.event.kind === 'turn.started') void this.options.reloadMessages()
      if (event.event.kind === 'turn.finished') this.reloadAfter(this.latest.finishing)
    }
    const others = (id: string) => state.decisions.filter(d => d.id !== id)
    if (event.type === 'decision.needed' && event.decision.conversationId === this.id) this.set({ ...this.latest, state: { ...state, decisions: [...others(event.decision.id), event.decision] } })
    if (event.type === 'decision.settled') this.set({ ...this.latest, state: { ...state, decisions: others(event.id) } })
  }

  /** The finished answer gives way to the stored one only when that is there. A newer turn has its own. */
  private reloadAfter(finished: LiveTurn | null) {
    const over = () => { if (this.latest.finishing === finished) this.set({ ...this.latest, finishing: null, asked: null }) }
    void this.options.reloadMessages().then(over, over)
  }

  /** Fast answers bring many events between two screen frames. Only the last result of each frame is drawn. */
  private set(next: OpenedConversation) {
    this.latest = next
    if (this.drawing) return
    this.drawing = true
    ;(this.options.nextFrame ?? requestAnimationFrame)(() => {
      this.drawing = false
      this.shown = this.latest
      for (const listener of this.listeners) listener()
    })
  }
}

/** What the backend's state leaves out: it is useful only while the turn is on screen. */
function around(now: OpenedConversation, event: ConversationEvent): Partial<OpenedConversation> {
  const note = (text: string) => ({ notes: [...now.notes, text] })
  switch (event.kind) {
    case 'turn.started': return { ...NOTHING, asked: event.text || null }
    case 'reasoning': return { thinking: now.thinking + event.text }
    case 'tool.finished': return { ended: { ...now.ended, [event.id]: { ok: event.ok, result: event.result } } }
    case 'notice': return note(event.text)
    case 'delegation.started': return note(`Started a helper: ${event.goal}`)
    case 'delegation.finished': return note(`A helper finished (${event.status}): ${event.summary}`)
    case 'turn.finished': {
      if (event.outcome === 'failed') return { failure: event.text || 'The agent failed and gave no reason.', finishing: null }
      const live = now.state?.live
      return { finishing: live ? { ...live, text: live.text || event.text } : null }
    }
    default: return {}
  }
}

/** The same rules the backend uses to build its state. */
export function applyEvent(state: ConversationState, event: ConversationEvent): ConversationState {
  switch (event.kind) {
    case 'turn.started': return { ...state, running: true, live: { startedAt: Date.now(), text: '', tools: [] }, queued: state.queued.filter(q => q.requestId !== event.requestId) }
    case 'text': return state.live ? { ...state, live: { ...state.live, text: state.live.text + event.text } } : state
    case 'tool.started': return state.live ? { ...state, live: { ...state.live, tools: [...state.live.tools, event.tool] } } : state
    case 'queue': return { ...state, queued: event.queued, lost: event.lost }
    case 'turn.finished': return { ...state, running: false, live: null, decisions: [] }
    case 'model': return { ...state, model: event.model }
    case 'connect': return { ...state, connect: event.connect }
    default: return state
  }
}

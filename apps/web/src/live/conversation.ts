/** One conversation on screen, kept current by the live link. Knows nothing about React.
 *  The backend sends the full state first and again whenever something may have been missed. That state replaces everything here,
 *  and events only ever add to it, so text is neither lost nor doubled. */
import type { ConversationEvent, ConversationState, ServerEvent } from '@workforce/protocol'

export interface Feed {
  onEvent(listener: (event: ServerEvent) => void): () => void
  watch(agentId: string, id: string): () => void
}
export interface OpenedConversation { state: ConversationState | null; error: { code: string; message: string } | null }

interface Options {
  /** The stored messages changed: load them again. */
  reloadMessages: () => void
  nextFrame?: (draw: () => void) => void
}

export class OpenConversation {
  private latest: OpenedConversation = { state: null, error: null }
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
      this.set({ state: event.state, error: null })
      return this.options.reloadMessages()
    }
    if (event.type === 'error' && event.conversationId === this.id) return this.set({ ...this.latest, error: { code: event.code, message: event.message } })
    const { state } = this.latest
    if (!this.started || !state) return
    if (event.type === 'conversation.event' && event.conversationId === this.id) {
      this.set({ state: applyEvent(state, event.event), error: null })
      if (event.event.kind === 'turn.started' || event.event.kind === 'turn.finished') this.options.reloadMessages()
    }
    const others = (id: string) => state.decisions.filter(d => d.id !== id)
    if (event.type === 'decision.needed' && event.decision.conversationId === this.id) this.set({ state: { ...state, decisions: [...others(event.decision.id), event.decision] }, error: null })
    if (event.type === 'decision.settled') this.set({ state: { ...state, decisions: others(event.id) }, error: null })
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

/** The same rules the backend uses to build its state. */
export function applyEvent(state: ConversationState, event: ConversationEvent): ConversationState {
  switch (event.kind) {
    case 'turn.started': return { ...state, running: true, live: { startedAt: Date.now(), text: '', tools: [] }, queued: state.queued.filter(q => q.requestId !== event.requestId) }
    case 'text': return state.live ? { ...state, live: { ...state.live, text: state.live.text + event.text } } : state
    case 'tool.started': return state.live ? { ...state, live: { ...state.live, tools: [...state.live.tools, event.tool] } } : state
    case 'turn.finished': return { ...state, running: false, live: null, decisions: [] }
    default: return state
  }
}

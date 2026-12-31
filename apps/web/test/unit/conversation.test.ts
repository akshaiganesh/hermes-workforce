import type { ConversationEvent, ConversationState, Decision, ServerEvent } from '@workforce/protocol'
import { beforeEach, expect, test } from 'vitest'
import { OpenConversation, type Feed } from '../../src/live/conversation.ts'

/** Stands in for LiveConnection: says what the test says, and records who watches what. */
class FakeFeed implements Feed {
  watching: string[] = []
  private listener?: (e: ServerEvent) => void
  onEvent = (listener: (e: ServerEvent) => void) => { this.listener = listener; return () => { this.listener = undefined } }
  watch = (agentId: string, id: string) => { this.watching.push(`${agentId}/${id}`); return () => { this.watching.pop() } }
  says(event: ServerEvent) { this.listener?.(event) }
}
const state = (over: Partial<ConversationState> = {}): ConversationState => ({ id: 'c1', agentId: 'scout', running: false, live: null, decisions: [], queued: [], workforce: false, ...over })
const running = (text: string) => state({ running: true, live: { startedAt: 1, text, tools: [] } })
const decision = (id: string, conversationId = 'c1') => ({ id, conversationId } as Decision)

let feed: FakeFeed, frames: (() => void)[], reloads: number, open: OpenConversation, drawn: number, close: () => void
const frame = () => frames.splice(0).forEach(f => f())
const says = (event: ConversationEvent, id = 'c1') => feed.says({ type: 'conversation.event', agentId: 'scout', conversationId: id, event })
const arrives = (s: ConversationState) => feed.says({ type: 'conversation.state', state: s })
const now = () => { frame(); return open.getSnapshot() }

beforeEach(() => {
  feed = new FakeFeed(); frames = []; reloads = 0; drawn = 0
  open = new OpenConversation(feed, 'scout', 'c1', { nextFrame: f => { frames.push(f) }, reloadMessages: () => { reloads++ } })
  close = open.subscribe(() => { drawn++ })
})

test('nothing is known until the backend has sent the state; then the messages are loaded', () => {
  expect(open.getSnapshot()).toEqual({ state: null, error: null })
  arrives(running('Hello'))
  expect(now().state).toEqual(running('Hello'))
  expect(reloads).toBe(1)
})

test('text is added in order', () => {
  arrives(running('One ')); says({ kind: 'text', text: 'two ' }); says({ kind: 'text', text: 'three' })
  expect(now().state!.live!.text).toBe('One two three')
})

test('a new full state replaces the text instead of adding to it', () => {
  arrives(running('One two')); says({ kind: 'text', text: ' three' }); arrives(running('One two three four'))
  expect(now().state!.live!.text).toBe('One two three four')
  expect(reloads).toBe(2)
})

test('an event before the first state is ignored, because that state already contains it', () => {
  says({ kind: 'text', text: 'two' }); arrives(running('One two'))
  expect(now().state!.live!.text).toBe('One two')
})

test('many events are drawn once per frame', () => {
  arrives(running('')); frame(); drawn = 0
  for (let i = 0; i < 500; i++) says({ kind: 'text', text: 'x' })
  expect(drawn).toBe(0)
  frame()
  expect(drawn).toBe(1)
  expect(open.getSnapshot().state!.live!.text).toHaveLength(500)
})

test('what is on screen never changes between two frames, and an earlier snapshot is not altered', () => {
  arrives(running('a')); const before = now()
  says({ kind: 'text', text: 'b' })
  expect(open.getSnapshot()).toBe(before)
  frame()
  expect(before.state!.live!.text).toBe('a')
})

test('a turn from start to end: a queued message becomes the running one, and the history is loaded at the end', () => {
  arrives(state({ queued: [{ requestId: 'r1', text: 'Go' }, { requestId: 'r2', text: 'Next' }] })); reloads = 0
  says({ kind: 'turn.started', requestId: 'r1', text: 'Go' })
  expect(now().state).toMatchObject({ running: true, live: { text: '', tools: [] }, queued: [{ requestId: 'r2' }] })
  const tool = { id: 't1', name: 'web_search', summary: 'dentists', args: {} }
  says({ kind: 'tool.started', tool })
  expect(now().state!.live!.tools).toEqual([tool])
  says({ kind: 'turn.finished', outcome: 'completed', text: 'Done' })
  expect(now().state).toMatchObject({ running: false, live: null, decisions: [] })
  expect(reloads).toBe(2) // the user's message at the start, the answer at the end
})

test('decisions of this conversation come and go; those of others do not appear', () => {
  arrives(running(''))
  feed.says({ type: 'decision.needed', decision: decision('d1') }); feed.says({ type: 'decision.needed', decision: decision('d1') })
  feed.says({ type: 'decision.needed', decision: decision('d2', 'c2') })
  expect(now().state!.decisions.map(d => d.id)).toEqual(['d1'])
  feed.says({ type: 'decision.settled', id: 'd1' })
  expect(now().state!.decisions).toEqual([])
})

test('other conversations do not mix in', () => {
  arrives(running('mine')); arrives({ ...running('other'), id: 'c2' }); says({ kind: 'text', text: 'other' }, 'c2')
  expect(now().state!.live!.text).toBe('mine')
})

test('a conversation that cannot be opened says why, and a later state clears that', () => {
  feed.says({ type: 'error', code: 'conversation_not_found', message: 'That conversation does not exist.', conversationId: 'c1' })
  expect(now().error).toEqual({ code: 'conversation_not_found', message: 'That conversation does not exist.' })
  arrives(state())
  expect(now().error).toBeNull()
})

test('it watches only while something shows it, and starts fresh when shown again', () => {
  expect(feed.watching).toEqual(['scout/c1'])
  arrives(running('old')); frame(); close()
  expect(feed.watching).toEqual([])
  close = open.subscribe(() => {})
  expect(feed.watching).toEqual(['scout/c1'])
  says({ kind: 'text', text: ' late' }) // the backend has not sent the state yet
  arrives(running('new'))
  expect(now().state!.live!.text).toBe('new')
})

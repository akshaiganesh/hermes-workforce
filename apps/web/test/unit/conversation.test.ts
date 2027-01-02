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
const state = (over: Partial<ConversationState> = {}): ConversationState => ({ id: 'c1', agentId: 'scout', running: false, live: null, decisions: [], queued: [], lost: [], workforce: false, readOnly: null, model: null, connect: null, ...over })
const running = (text: string) => state({ running: true, live: { startedAt: 1, text, tools: [] } })
const decision = (id: string, conversationId = 'c1') => ({ id, conversationId } as Decision)

let loaded: () => void
let feed: FakeFeed, frames: (() => void)[], reloads: number, open: OpenConversation, drawn: number, close: () => void
const frame = () => frames.splice(0).forEach(f => f())
const says = (event: ConversationEvent, id = 'c1') => feed.says({ type: 'conversation.event', agentId: 'scout', conversationId: id, event })
const arrives = (s: ConversationState) => feed.says({ type: 'conversation.state', state: s })
const now = () => { frame(); return open.getSnapshot() }

beforeEach(() => {
  feed = new FakeFeed(); frames = []; reloads = 0; drawn = 0
  open = new OpenConversation(feed, 'scout', 'c1', { nextFrame: f => { frames.push(f) }, reloadMessages: () => { reloads++; return new Promise<void>(r => { loaded = r }) } })
  close = open.subscribe(() => { drawn++ })
})

test('nothing is known until the backend has sent the state; then the messages are loaded', () => {
  expect(open.getSnapshot()).toMatchObject({ state: null, error: null })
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

// ---- What the backend's state does not hold ---------------------------------------------------------------------------

test('thinking is shown while it arrives, and is gone with the next turn', () => {
  arrives(running('')); says({ kind: 'reasoning', text: 'First ' }); says({ kind: 'reasoning', text: 'this' })
  expect(now().thinking).toBe('First this')
  says({ kind: 'turn.finished', outcome: 'completed', text: 'Done' }); says({ kind: 'turn.started', requestId: null, text: 'Next' })
  expect(now().thinking).toBe('')
})

test('a tool that has finished shows how it ended', () => {
  arrives(running(''))
  says({ kind: 'tool.started', tool: { id: 't1', name: 'web_search', summary: 'dentists', args: {} } })
  expect(now().ended).toEqual({})
  says({ kind: 'tool.finished', id: 't1', name: 'web_search', ok: false, result: 'No network' })
  expect(now().ended).toEqual({ t1: { ok: false, result: 'No network' } })
})

test('the finished answer stays on screen until the stored messages have been loaded, so it never blinks', async () => {
  arrives(running('Hel')); says({ kind: 'text', text: 'lo' }); says({ kind: 'turn.finished', outcome: 'completed', text: 'Hello' })
  expect(now().state!.live).toBeNull()
  expect(now().finishing).toMatchObject({ text: 'Hello' })
  loaded(); await Promise.resolve(); await Promise.resolve()
  expect(now().finishing).toBeNull()
})

test('an older load that ends late does not remove the answer of a newer turn', async () => {
  arrives(running('One')); says({ kind: 'turn.finished', outcome: 'completed', text: 'One' }); const first = loaded
  says({ kind: 'turn.started', requestId: null, text: 'q' }); says({ kind: 'text', text: 'Two' }); says({ kind: 'turn.finished', outcome: 'completed', text: 'Two' })
  first(); await Promise.resolve(); await Promise.resolve()
  expect(now().finishing).toMatchObject({ text: 'Two' })
})

test('a turn that failed says why, until the next one starts', () => {
  arrives(running('')); says({ kind: 'turn.finished', outcome: 'failed', text: 'The model refused: no credit' })
  expect(now().failure).toBe('The model refused: no credit')
  expect(now().finishing).toBeNull()
  says({ kind: 'turn.started', requestId: null, text: 'Again' })
  expect(now().failure).toBeNull()
})

test('a failure without words still says that it failed; a stopped answer is no failure', () => {
  arrives(running('')); says({ kind: 'turn.finished', outcome: 'failed', text: '' })
  expect(now().failure).toMatch(/failed/i)
  arrives(running('a')); says({ kind: 'turn.finished', outcome: 'interrupted', text: '' })
  expect(now().failure).toBeNull()
})

test('the question being answered is known until the history has it', () => {
  arrives(state()); says({ kind: 'turn.started', requestId: 'r1', text: 'Find dentists' })
  expect(now().asked).toBe('Find dentists')
  arrives(running('x'))
  expect(now().asked).toBeNull() // the backend's state does not say, and the history does by then
})

test('notices and helpers appear as short lines of the running turn', () => {
  arrives(running('')); says({ kind: 'notice', text: 'Shortened the history' }); says({ kind: 'delegation.started', id: 'h1', goal: 'Check the site' }); says({ kind: 'delegation.finished', id: 'h1', status: 'completed', summary: 'Fine' })
  expect(now().notes).toEqual(['Shortened the history', 'Started a helper: Check the site', 'A helper finished (completed): Fine'])
})
test('what waits its turn follows the backend', () => {
  arrives(running('a')); says({ kind: 'queue', queued: [{ requestId: 'r2', text: 'Next' }], lost: [] }); expect(now().state).toMatchObject({ queued: [{ text: 'Next' }], live: { text: 'a' } }); says({ kind: 'queue', queued: [], lost: [] }); expect(now().state!.queued).toEqual([])
})
test('what the backend says about lost messages replaces what was known', () => {
  arrives(state({ lost: [{ requestId: 'r1', text: 'Long work' }] })); expect(now().state!.lost).toHaveLength(1); says({ kind: 'queue', queued: [], lost: [] }); expect(now().state!.lost).toEqual([])
})

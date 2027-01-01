import type { Agent, SecurityState, ServerEvent } from '@workforce/protocol'
import { QueryClient } from '@tanstack/react-query'
import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import { keys } from '../../src/api/queries.ts'
import { Refresher } from '../../src/live/refresh.ts'

let client: QueryClient, asked: string[], refresher: Refresher
const hears = (...events: ServerEvent[]) => events.forEach(e => refresher.hear(e))

beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient(); asked = []
  vi.spyOn(client, 'invalidateQueries').mockImplementation(async filter => { asked.push(JSON.stringify(filter!.queryKey)) })
  refresher = new Refresher(client)
})
afterEach(() => { refresher.stop(); vi.useRealTimers() })

test('an event reloads only the lists it can have changed', () => {
  const cases: [ServerEvent, (readonly unknown[])[]][] = [
    [{ type: 'conversations.changed', agentId: 'scout' }, [keys.chats('scout')]],
    [{ type: 'groups.changed', groupIds: ['g1'] }, [keys.groups]],
    [{ type: 'tasks.changed', taskIds: ['t1'] }, [keys.tasks, keys.goals]],
    [{ type: 'decision.needed', decision: { id: 'd' } as never }, [keys.decisions]],
    [{ type: 'decision.settled', id: 'd' }, [keys.decisions]],
    [{ type: 'memory.changed' }, [keys.memory]],
    [{ type: 'activity', item: {} as never }, [keys.activity]],
    [{ type: 'activity', item: { kind: 'agent.changed' } as never }, [keys.activity, keys.setup, keys.memory]],
    [{ type: 'security', state: {} as never }, [keys.audit, keys.setup]],
    [{ type: 'status', hermes: 'connected' }, []],
    [{ type: 'conversation.event', agentId: 'scout', conversationId: 'c', event: { kind: 'text', text: 'x' } }, []],
  ]
  for (const [event, expected] of cases) {
    asked = []; hears(event); vi.runAllTimers()
    expect(asked, event.type).toEqual(expected.map(k => JSON.stringify(k)))
  }
})

test('many events in a short time reload each list at once and once more at the end, not every time', () => {
  for (let i = 0; i < 50; i++) { hears({ type: 'tasks.changed', taskIds: [`t${i}`] }); vi.advanceTimersByTime(10) }
  vi.runAllTimers()
  expect(asked.filter(k => k === JSON.stringify(keys.tasks)).length).toBeLessThanOrEqual(3)
  expect(asked.length).toBeGreaterThan(0)
})

test('agents and the security state arrive whole, so nothing is asked for', () => {
  const agents = [{ id: 'scout' }] as Agent[], state = { healthy: false } as SecurityState
  hears({ type: 'agents.changed', agents }, { type: 'security', state }); vi.runAllTimers()
  expect(client.getQueryData(keys.agents)).toBe(agents)
  expect(client.getQueryData(keys.security)).toBe(state)
  expect(asked).toEqual([JSON.stringify(keys.audit), JSON.stringify(keys.setup)]) // the guard's log is not sent
})

test('nothing is reloaded after it has stopped', () => {
  hears({ type: 'memory.changed' }); refresher.stop(); vi.runAllTimers()
  expect(asked).toEqual([])
})

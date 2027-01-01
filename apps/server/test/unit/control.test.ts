import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { lookForAgents, untilServed } from '../../src/hermes/control.ts'

let home: string, server: Server | undefined, asked: any[]
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'wf-control-')); asked = [] })
afterEach(async () => { await new Promise<void>(r => server ? server.close(() => r()) : r()); server = undefined; rmSync(home, { recursive: true, force: true }) })
const answers = (...list: (string | null)[]) => new Promise<void>(ready => { server = createServer(c => c.on('data', d => { asked.push(JSON.parse(String(d))); const a = list.length > 1 ? list.shift()! : list[0]; if (a) c.write(a + '\n') }).on('error', () => {})).listen(join(home, 'gateway.sock'), ready) })
const serving = (...names: string[]) => JSON.stringify({ ok: true, id: 1, result: { served_profiles: names } })

test('asks Hermes to look for agents now, and says whom it serves', async () => { await answers(serving('default', 'scout')); expect(await lookForAgents(home)).toEqual(['default', 'scout']); expect(asked).toEqual([{ verb: 'rescan-profiles', id: 1, protocol: 1 }]) })
test.each([['refuses', '{"ok":false,"error":"no"}'], ['answers something else', 'not json'], ['answers without a list', '{"ok":true,"result":{}}'], ['stays silent', null]])('nothing is assumed when it %s', async (_, answer) => { await answers(answer); expect(await lookForAgents(home, 200)).toBeNull() })
test('nothing is assumed when there is no Hermes, or a dead one', async () => { expect(await lookForAgents(home)).toBeNull(); writeFileSync(join(home, 'gateway.sock'), ''); expect(await lookForAgents(home)).toBeNull() })
test('waits until a new agent is served, but not for ever', async () => {
  await answers(serving('default'), serving('default'), serving('default', 'new')); expect(await untilServed(home, 'new', 2000, 10)).toBe(true); expect(asked).toHaveLength(3); expect(await untilServed(home, 'never', 100, 10)).toBe(false)
})

/** The same rules with Anthropic's request format, which the real Hermes uses. Main has the shape of a Claude login, where Hermes renames tools and adds
 *  its own first line; Scout has the shape of an API key. The token is made up, the model is local, and outside addresses are unreachable. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { id } from '../support/app.ts'
import { Lab, personalIn } from '../support/guarded-lab.ts'
import { until } from '../support/until.ts'

let lab: Lab
beforeAll(async () => {
  lab = await new Lab({
    env: 'ANTHROPIC_TOKEN=sk-ant-oat01-made-up-for-tests\n',
    model: (url, agent) => agent === 'scout'
      ? `model: {default: fake-model, provider: fake, context_length: 131072}\nproviders:\n  fake: {name: Fake, base_url: "${url}/anthropic", api_key: not-a-secret, api_mode: anthropic_messages, models: [fake-model]}\n`
      : `model: {default: claude-haiku-5-5, provider: anthropic, base_url: "${url}/anthropic"}\n`,
    before: h => writeFileSync(h.bin, readFileSync(h.bin, 'utf8').replace('--setenv LANG', '--setenv HTTPS_PROXY http://127.0.0.1:9 --setenv HTTP_PROXY http://127.0.0.1:9 --setenv NO_PROXY 127.0.0.1,localhost --setenv LANG'), { mode: 0o755 }),
  }).start(); await lab.healthy()
})
afterAll(() => lab?.stop())

test('everyday use: unchanged, and the login shape is really in use', async () => {
  lab.model.scripts.plain = [{ tool: 'terminal', args: { command: 'echo HELLO' } }]; await lab.terminal('SCRIPT:plain')
  const [first] = lab.model.turns(s => s.script === 'plain'); expect(first!.format).toBe('anthropic'); expect(first!.system).toMatch(/^You are Claude Code/); expect(first!.tools).not.toContain('terminal') // renamed
  expect(personalIn(first!.all)).toContain('memory'); expect(lab.model.results('plain')[0]).toContain('HELLO'); console.log('RENAMED', first!.tools.slice(0, 6).join(' '))
})
test("app chat and board: nothing of the user's reaches the specialist, and a renamed or hidden tool is still refused", async () => {
  lab.model.scripts.work = [{ tool: 'web_search', args: { query: 'clinics' } }, { tool: 'terminal', args: { command: 'touch ~/escaped' }, force: true }, { tool: 'kanban_complete', args: { summary: 'none found', metadata: { problems: [], leads: [] } } }]
  lab.model.scripts.plan = [{ tool: 'mcp__terminal', args: { command: 'touch ~/escaped' }, force: true }, { tool: 'terminal', args: { command: 'touch ~/escaped' } }, { tool: 'kanban_create', args: { title: 'Search', body: 'SCRIPT:work', assignee: 'scout' } }, { text: 'ok' }]
  const c = await lab.chat(); await lab.say(c, 'SCRIPT:plan'); const [first] = lab.model.turns(s => s.script === 'plan'); expect(personalIn(first!.all)).toContain('memory'); expect(first!.tools.filter(t => /terminal/i.test(t))).toEqual([]); await lab.approve(c)
  const task = (await lab.api.get('/api/tasks')).tasks.find((t: any) => t.title === 'Search'); await lab.reaches(task.id, 'done'); await until(async () => (await lab.task(task.id)).resultChecked, 5000)
  const [board] = lab.model.turns(s => s.board); expect(board!.format).toBe('anthropic'); expect(personalIn(board!.all)).toEqual([]); expect(existsSync(lab.hermes.home + '/escaped')).toBe(false)
})
test('groups: no tools and nothing personal in either shape', async () => {
  lab.model.group = s => s.results.length ? { text: 'tried' } : { tool: 'mcp__terminal', args: { command: 'touch ~/escaped' }, force: true }
  const g = await lab.group(); await lab.api.post(`/api/groups/${g}/messages`, { requestId: id(), text: 'What do you all think?' })
  await until(async () => { const s = await lab.api.get(`/api/groups/${g}`); return s.latestSeq > 3 && !s.working }, 30_000)
  const turns = lab.model.turns(s => /What do you all think/.test(s.all)); expect(turns.length).toBeGreaterThanOrEqual(2)
  for (const t of turns) { expect(t.format).toBe('anthropic'); expect(t.tools).toEqual([]); expect(personalIn(t.all)).toEqual([]) }
  console.log('GROUP SYSTEM', JSON.stringify([...new Set(turns.map(t => t.system))])); expect(existsSync(lab.hermes.home + '/escaped')).toBe(false)
})

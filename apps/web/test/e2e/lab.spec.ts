import { spawn, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

const WEB = join(import.meta.dirname, '../..')
const PORT = 18891

function lab(port: number) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'test/lab.ts'], { cwd: WEB, env: { ...process.env, WORKFORCE_LAB_PORT: String(port) }, stdio: ['pipe', 'pipe', 'pipe'] })
  const ended = new Promise<number | null>(r => child.once('exit', r)), run = { child, ended, said: '' }
  for (const out of [child.stdout, child.stderr]) out.on('data', d => { run.said += d })
  return run
}
/** Every program whose command line or folder mentions the lab's own folder. */
const using = (folder: string) => readdirSync('/proc').filter(p => /^\d+$/.test(p)).filter(p => { try { return readFileSync(`/proc/${p}/cmdline`, 'utf8').includes(folder) } catch { return false } })
const end = async (child: ChildProcess) => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') }

test('npm run lab: the whole team with a verified guard, and nothing left after Ctrl+C', async ({ page }) => {
  test.setTimeout(120_000)
  const run = lab(PORT)
  try {
    await expect.poll(() => run.said, { timeout: 60_000 }).toMatch(/[A-Z0-9]{4}-[A-Z0-9]{4}/)
    const folder = /\/tmp\/hermes-sbx-\w+/.exec(run.said)![0]
    expect(using(folder).length).toBeGreaterThan(0)
    await page.goto(`http://localhost:${PORT}/pair`)
    await page.getByLabel('Pairing code').fill(/[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(run.said)![0])
    await page.getByRole('button', { name: 'Pair this device' }).click()
    await expect(page.getByTestId('connection')).toHaveText('Connected')
    const get = (path: string) => page.evaluate(async path => (await fetch(path)).json(), path)
    await expect.poll(async () => (await get('/api/security')).healthy, { timeout: 30_000 }).toBe(true)
    expect((await get('/api/agents')).agents.map((a: { id: string }) => a.id).sort()).toEqual(['default', 'qualifier', 'scout', 'writer'])

    // The app opens in the leader's chat, beside everyone else.
    await page.goto(`http://localhost:${PORT}/`); await expect(page).toHaveURL(/\/chats\/default$/); await expect(page.getByRole('textbox', { name: 'Message Main Hermes' })).toBeVisible()
    for (const name of ['Main Hermes', 'scout', 'qualifier', 'writer']) await expect(page.getByRole('navigation', { name: 'Bots' }).getByRole('link', { name })).toBeVisible()

    // A second code without starting again.
    run.said = ''; run.child.stdin.write('\n')
    await expect.poll(() => run.said).toMatch(/[A-Z0-9]{4}-[A-Z0-9]{4}/)

    run.child.kill('SIGINT')
    expect(await run.ended).toBe(0)
    expect(existsSync(folder)).toBe(false)
    expect(using(folder)).toEqual([])
    await expect(fetch(`http://localhost:${PORT}`)).rejects.toThrow()
  } finally { await end(run.child) }
})

test('it refuses the address of your own app', async () => {
  const run = lab(8791)
  try {
    expect(await run.ended).toBe(1)
    expect(run.said).toContain('belongs to your own app')
  } finally { await end(run.child) }
})

test('it says so when its address is already in use', async () => {
  const other = createServer().listen(PORT + 10, '127.0.0.1'), run = lab(PORT + 10)
  try {
    expect(await run.ended).toBe(1)
    expect(run.said).toContain('already in use')
  } finally { await end(run.child); other.close() }
})

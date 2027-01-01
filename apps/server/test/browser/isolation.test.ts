import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Cdp } from '../../src/browser/cdp.ts'
import { BrowserPage, type View } from '../../src/browser/page.ts'
import { BrowserSandbox, canLimit, findEngine } from '../../src/browser/sandbox.ts'
import { Site } from '../support/site.ts'

const site = new Site(), dir = mkdtempSync(join(tmpdir(), 'wf-iso-')), open: BrowserSandbox[] = []
const browser = async (profile: string) => { const box = new BrowserSandbox({ engine: findEngine()!, profile: join(dir, profile), stands: site.stands }); open.push(box); await box.start(); return { box, page: await BrowserPage.open(await Cdp.open(box.control), { ask: async () => true }) } }
beforeAll(() => site.start())
afterAll(() => { open.forEach(b => b.stop()); site.stop(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })
const number = (v: View, part: string) => Number(/\[(\d+)\]/.exec(v.things.find(t => t.includes(part))!)![1])

/** A program in the browser's place: what an attacker has after breaking out of the browser itself. */
async function breakout(script: string): Promise<string> {
  const program = join(mkdtempSync(join(dir, 'bad-')), 'browser'); writeFileSync(program, `#!/usr/bin/python3 -I\n${script}\n`, { mode: 0o755 })
  const box = new BrowserSandbox({ engine: { name: 'chromium', program }, profile: join(dir, 'bad') }); open.push(box)
  void box.start().catch(() => {}); for (const end = Date.now() + 10_000; !box.log.includes('END') && Date.now() < end && (box.running || !box.pid);) await new Promise(r => setTimeout(r, 50))
  const { log } = box; box.stop(); return log
}

describe('one bot, one browser', () => {
  it('a sign-in stays with its own bot, and survives closing the browser', async () => {
    const a = await browser('ann'), b = await browser('ben'), login = await a.page.go('http://shop.test/login')
    await a.page.byUser({ kind: 'open', url: 'http://shop.test/in' }); await new Promise(r => setTimeout(r, 800)) // the user signs in
    expect(login.things.join()).toContain('Password'); a.page.handBack()
    expect((await a.page.go('http://shop.test/me')).text).toContain('Signed in'); expect((await b.page.go('http://shop.test/me')).text).toContain('Nobody')
    await new Promise(r => setTimeout(r, 100)); await a.box.end(); b.box.stop()
    const again = await browser('ann'); expect((await again.page.go('http://shop.test/me')).text).toContain('Signed in'); await again.box.end()
  })
  it('a website cannot reach this computer, the home network or a cloud provider through it', async () => {
    const { box, page } = await browser('net'); await page.go('http://shop.test/inside'); await new Promise(r => setTimeout(r, 1500))
    const { text } = await page.view(); expect(text.match(/blocked/g)).toHaveLength(7); expect(text).not.toMatch(/REACHED|GOT/)
    for (const url of ['http://127.0.0.1:8790/', 'http://localhost/', 'http://169.254.169.254/', 'http://192.168.1.1/']) await expect(page.go(url)).rejects.toThrow('not on the public internet')
    await expect(page.go('file:///etc/passwd')).rejects.toThrow('Only http'); box.stop()
  })
})

describe('after a full break-out of the browser', () => {
  it('there is no home folder, no other process, no network and no way to write outside its own folder', async () => {
    const log = await breakout(`
import os, socket
def t(name, f):
    try: print(name, 'YES', f(), flush=True)
    except BaseException as e: print(name, 'no', type(e).__name__, flush=True)
t('home', lambda: os.listdir(${JSON.stringify(homedir())}))
t('hermes', lambda: open(${JSON.stringify(join(homedir(), '.hermes/config.yaml'))}).read(5))
t('shadow', lambda: open('/etc/passwd').read(5))
t('usr', lambda: open('/usr/x', 'w'))
t('docker', lambda: socket.socket(socket.AF_UNIX).connect('/var/run/docker.sock'))
t('bus', lambda: socket.socket(socket.AF_UNIX).connect('/run/user/1000/bus'))
t('net', lambda: socket.create_connection(('1.1.1.1', 443), 2))
t('host', lambda: socket.create_connection(('127.0.0.1', 8790), 2))
print('environment', sorted(os.environ), flush=True)
print('processes', len([p for p in os.listdir('/proc') if p.isdigit()]), flush=True)
print('END', flush=True)`)
    for (const what of ['home', 'hermes', 'shadow', 'usr', 'docker', 'bus', 'net', 'host']) expect(log, what).toMatch(new RegExp(`^${what} no`, 'm'))
    expect(Number(/processes (\d+)/.exec(log)![1])).toBeLessThan(6); expect(log).not.toMatch(/SESSION|TOKEN|KEY|DBUS/)
  })
  it.runIf(canLimit())('it cannot use up the memory of the computer', async () => {
    const log = await breakout("import subprocess, sys\nr = subprocess.run([sys.executable, '-c', 'x = bytearray(3_000_000_000); print(len(x))'], capture_output=True, text=True)\nprint('code', r.returncode, r.stdout, flush=True)\nprint('END', flush=True)")
    expect(log).not.toContain('3000000000')
  })
  it('only this user can open its remote control', async () => { const { box } = await browser('ctl'); expect(readFileSync(`/proc/${box.pid}/comm`, 'utf8')).toBeTruthy(); const { statSync } = await import('node:fs'); expect(statSync(join(box.control, '..')).mode & 0o077).toBe(0); box.stop() })
})

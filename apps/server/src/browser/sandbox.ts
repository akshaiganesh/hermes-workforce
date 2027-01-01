/** One browser in its own sandbox: no network, no home folder, no other processes, its own cookies, and a limit on memory.
 *  The browser is the part that meets hostile websites, so this wall does not rely on the browser being free of errors. */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Cdp } from './cdp.ts'
import { Egress, type EgressOptions } from './egress.ts'

export interface Engine { name: 'chromium' | 'obscura'; /** The program's folder is the only thing of the user's that the sandbox sees. */ program: string }
export interface SandboxOptions extends EgressOptions { engine: Engine; /** Where this browser keeps its cookies. Nothing else writes there. */ profile: string; memoryMb?: number }

const INSIDE = join(import.meta.dirname, 'inside.py'), START_MS = 20_000
const SIZE = '1280,800'

const CHROMIUM = ['--headless', '--no-sandbox', '--remote-debugging-port=9222', '--user-data-dir=/profile', '--proxy-server=http://127.0.0.1:3128', '--proxy-bypass-list=<-loopback>', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-breakpad', '--disable-features=Translate,MediaRouter,OptimizationHints,DialMediaRouteProvider', '--mute-audio', '--password-store=basic', '--renderer-process-limit=3', `--window-size=${SIZE}`, 'about:blank']
const OBSCURA = ['--proxy', 'http://127.0.0.1:3128', 'serve', '--port', '9222', '--storage-dir', '/profile']

export const argumentsOf = (engine: Engine) => engine.name === 'chromium' ? CHROMIUM : OBSCURA

let limits: boolean | undefined
/** systemd can hold a whole process tree to a limit. Without it the browser still runs, only without that limit. */
export function canLimit(): boolean { return limits ??= (() => { try { execFileSync('systemd-run', ['--user', '--scope', '-q', '-p', 'MemoryMax=64M', 'true'], { stdio: 'ignore', timeout: 5000 }); return true } catch { return false } })() }

/** The newest small Chromium on this computer, or what the settings name. */
export function findEngine(env: NodeJS.ProcessEnv = process.env): Engine | null {
  const chosen = env.WORKFORCE_BROWSER
  if (chosen) return existsSync(chosen) ? { name: /obscura/.test(chosen) ? 'obscura' : 'chromium', program: chosen } : null
  const cache = join(homedir(), '.cache/ms-playwright'), shells = existsSync(cache) ? readdirSync(cache).filter(f => /^chromium_headless_shell-\d+$/.test(f)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1])) : []
  for (const path of [...shells.map(f => join(cache, f, 'chrome-headless-shell-linux64/chrome-headless-shell')), '/opt/google/chrome/chrome', '/usr/lib/chromium/chromium']) if (existsSync(path)) return { name: 'chromium', program: path }
  return null
}

export class BrowserSandbox {
  private readonly link = mkdtempSync(join(tmpdir(), 'wf-b-'))
  private readonly egress: Egress
  private child: ChildProcess | undefined
  log = ''
  /** The browser's remote control. Only this user can open it. */
  readonly control = join(this.link, 'control.sock')
  constructor(private readonly o: SandboxOptions) { chmodSync(this.link, 0o700); this.egress = new Egress(join(this.link, 'out.sock'), o) }

  get pid() { return this.child?.pid }
  get running() { return !!this.child && this.child.exitCode === null && this.child.signalCode === null }

  async start(): Promise<void> {
    mkdirSync(this.o.profile, { recursive: true, mode: 0o700 })
    await this.egress.open()
    const { program } = this.o.engine, mb = this.o.memoryMb ?? 1024
    const box = ['bwrap', '--unshare-all', '--die-with-parent', '--new-session', '--cap-drop', 'ALL', '--hostname', 'browser', '--clearenv',
      '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
      ...['/etc/fonts', '/etc/ssl', '/etc/ca-certificates', '/etc/ld.so.cache', '/etc/alternatives'].flatMap(p => ['--ro-bind-try', p, p]),
      '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--dir', '/home/browser',
      '--ro-bind', dirname(program), '/browser', '--ro-bind', INSIDE, '/inside.py', '--bind', this.o.profile, '/profile', '--bind', this.link, '/link',
      '--setenv', 'HOME', '/home/browser', '--setenv', 'PATH', '/usr/bin', '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'TMPDIR', '/tmp',
      '/usr/bin/python3', '-I', '/inside.py', `/browser/${program.split('/').at(-1)}`, ...argumentsOf(this.o.engine)]
    const command = canLimit() ? ['systemd-run', '--user', '--scope', '-q', '--collect', '-p', `MemoryMax=${mb}M`, '-p', 'MemorySwapMax=0', '-p', 'TasksMax=300', ...box] : box
    const child = this.child = spawn(command[0]!, command.slice(1), { stdio: ['ignore', 'pipe', 'pipe'], detached: false })
    for (const s of [child.stdout!, child.stderr!]) s.on('data', d => { this.log = (this.log + d).slice(-4000) })
    child.on('error', error => { this.log += error.message })
    for (const end = Date.now() + START_MS; !existsSync(this.control);) {
      if (!this.running || Date.now() > end) { this.stop(); throw new Error(`The browser did not start. ${this.log.slice(-300)}`) }
      await new Promise(r => setTimeout(r, 25))
    }
  }

  /** Lets the browser write its cookies down first. A page cannot hold this up for long. */
  async end(ms = 3000): Promise<void> {
    if (this.running) await Promise.race([Cdp.open(this.control, 500).then(async c => { await c.send('Browser.close', {}, undefined, 1000).catch(() => {}); await new Promise(r => this.running ? this.child!.once('exit', r) : r(null)) }).catch(() => {}), new Promise(r => setTimeout(r, ms))])
    this.stop()
  }
  /** At once: the sandbox ends with its first process, and everything in it. */
  stop() { if (this.running) this.child!.kill('SIGKILL'); this.egress.close(); rmSync(this.link, { recursive: true, force: true }) }
}

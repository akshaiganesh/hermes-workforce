/** A real Hermes gateway in a bubblewrap sandbox: its own home and process space, Hermes's program files
 *  read-only, and none of the user's configuration, credentials, sessions or processes visible. */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const HERMES = join(homedir(), '.hermes')
const CODE = join(HERMES, 'hermes-agent')

/** The dependency environment the installed Hermes selected (read-only use). */
function hermesVenv(): string {
  const installs = join(HERMES, 'installs')
  for (const key of readdirSync(installs)) {
    const facts = join(installs, key, 'facts.json')
    if (existsSync(facts)) return JSON.parse(readFileSync(facts, 'utf8')).packages.venv.environment
  }
  throw new Error('No Hermes dependency environment found')
}

export interface SandboxOptions { modelUrl: string; agents?: string[]; config?: string }

export class HermesSandbox {
  readonly root = realpathSync(mkdtempSync(join(tmpdir(), 'hermes-sbx-')))
  readonly bin = join(this.root, 'hermes')
  private child?: ChildProcess
  log = ''

  constructor(private readonly options: SandboxOptions) {
    const home = join(this.root, 'home')
    mkdirSync(join(home, '.hermes'), { recursive: true })
    mkdirSync(join(home, 'state'))
    writeFileSync(join(home, '.hermes', 'config.yaml'), `model:
  default: fake-model
  provider: fake
  context_length: 131072
providers:
  fake:
    name: Fake
    base_url: ${options.modelUrl}
    api_key: not-a-secret
    api_mode: chat_completions
    models: [fake-model]
gateway:
  multiplex_profiles: true
approvals:
  mode: manual
security:
  allow_lazy_installs: false
telemetry:
  shared_metrics: {enabled: false, send: false}
kanban:
  auto_decompose: false
  dispatch_interval_seconds: 2
${options.config ?? ''}`)
    const venv = hermesVenv()
    // --as-pid-1 is not used: bwrap reaps for us, and the PID namespace dies with its first process.
    writeFileSync(this.bin, `#!/bin/sh
exec bwrap --unshare-pid --unshare-ipc --die-with-parent --new-session \\
  --ro-bind /usr /usr --ro-bind /etc /etc --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/sbin /sbin \\
  --ro-bind-try /run/systemd/resolve /run/systemd/resolve --proc /proc --dev /dev --tmpfs /tmp --tmpfs /home \\
  --ro-bind ${CODE} ${CODE} --ro-bind ${HERMES}/tools ${HERMES}/tools --ro-bind ${venv} ${venv} \\
  --bind ${home} ${home} --chdir ${home} --clearenv --setenv HOME ${home} --setenv PATH /usr/bin:/bin --setenv LANG C.UTF-8 \\
  --setenv PYTHONPATH ${CODE} --setenv PYTHONDONTWRITEBYTECODE 1 --setenv HERMES_INSTALL_STATE_DIR ${home}/state \\
  ${venv}/bin/python -m hermes_cli.main "$@"
`, { mode: 0o755 })
  }

  get home() { return join(this.root, 'home') }
  get hermesHome() { return join(this.home, '.hermes') }

  async cli(...args: string[]): Promise<string> {
    const { stdout } = await run(this.bin, args, { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 })
    return stdout
  }

  /** Create the agents, then start the gateway and wait until it can be attached. */
  async start(): Promise<this> {
    for (const agent of this.options.agents ?? []) {
      if (!existsSync(join(this.hermesHome, 'profiles', agent))) await this.cli('profile', 'create', agent, '--clone')
    }
    return this.startGateway()
  }

  async startGateway(): Promise<this> {
    this.child = spawn(this.bin, ['gateway', 'run'], { stdio: ['ignore', 'pipe', 'pipe'] })
    const collect = (d: Buffer) => { this.log = (this.log + d).slice(-20_000) }
    this.child.stdout!.on('data', collect)
    this.child.stderr!.on('data', collect)
    const deadline = Date.now() + 45_000
    while (Date.now() < deadline) {
      if (this.child.exitCode !== null) throw new Error(`Gateway exited: ${this.log}`)
      if (existsSync(join(this.hermesHome, 'gateway.sock')) &&
          await this.cli('gateway', 'attach', '--json').then(o => JSON.parse(o).state === 'ready', () => false)) return this
      await new Promise(r => setTimeout(r, 200))
    }
    throw new Error(`Gateway did not start: ${this.log}`)
  }

  /** Kill the sandboxed gateway (only our own child). */
  async stopGateway(signal: NodeJS.Signals = 'SIGKILL'): Promise<void> {
    const child = this.child
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const gone = new Promise<void>(r => child.once('exit', () => r()))
    child.kill(signal)
    await gone
  }

  async destroy(): Promise<void> {
    await this.stopGateway()
    rmSync(this.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

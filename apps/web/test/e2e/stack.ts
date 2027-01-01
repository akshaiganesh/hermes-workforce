/** Everything the web app needs, for real: the unmodified Phase 1 backend started from its own `main.ts`, a Hermes gateway
 *  in its sandbox with a fake model, and the web app behind the same proxy used in development. Nothing here can reach
 *  the user's Hermes or data. */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { startFakeModel } from '../../../server/test/support/fake-model.ts'
import { HermesSandbox } from '../../../server/test/support/sandbox.ts'
import { ScriptedModel } from '../../../server/test/support/scripted-model.ts'
import { requireSeparate } from '../../../server/test/support/separate.ts'
import { installTeam } from '../../../server/test/support/team.ts'

const WEB = join(import.meta.dirname, '../..')
const SERVER = join(WEB, '../server')
const VITE = join(WEB, '../../node_modules/vite/bin/vite.js')

export interface StackOptions {
  /** `preview` serves the production build; `dev` is what `npm run dev:web` starts. */
  mode?: 'preview' | 'dev'
  /** The whole team with the guard, answering from this scripted model. Heavy: one at a time. */
  team?: ScriptedModel
  ports?: { web: number; api: number }
}

export class Stack {
  private api?: ChildProcess
  private web?: ChildProcess
  private readonly dataDir = mkdtempSync(join(tmpdir(), 'wf-web-'))

  private constructor(readonly url: string, private readonly apiPort: number, private readonly model: { close(): unknown }, readonly hermes: HermesSandbox) {}

  static async start({ mode = 'preview', team, ports }: StackOptions = {}): Promise<Stack> {
    const { web: webPort, api: apiPort } = ports ?? { web: await freePort(), api: await freePort() }
    const model = await (team?.start() ?? startFakeModel())
    const hermes = new HermesSandbox({ modelUrl: model.url })
    const stack = new Stack(`http://localhost:${webPort}`, apiPort, model, hermes)
    try {
      requireSeparate({ hermesHome: hermes.hermesHome, hermesBin: hermes.bin, dataDir: stack.dataDir, ports: [webPort, apiPort] })
      if (team) installTeam(hermes, model.url)
      await hermes.start()
      await stack.startApi()
      // Several stacks serve the same finished build at once; Vite allows one server per project unless told otherwise.
      stack.web = start([VITE, ...(mode === 'preview' ? ['preview'] : []), '--bypass-lock'], {
        cwd: WEB, env: { ...process.env, WORKFORCE_WEB_PORT: String(webPort), WORKFORCE_API_URL: `http://127.0.0.1:${apiPort}` } })
      await answers(stack.url, stack.web)
    } catch (error) { await stack.stop(); throw error }
    return stack
  }

  async startApi() {
    this.api = start(['--import', 'tsx', 'src/main.ts'], { cwd: SERVER, env: this.env })
    await answers(`http://127.0.0.1:${this.apiPort}/readyz`, this.api)
  }
  async stopApi() { await end(this.api) }

  /** A one-time code, from the same command the user runs. */
  async pairingCode(): Promise<string> {
    const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', 'src/cli/pair.ts'], { cwd: SERVER, env: this.env })
    return /[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(stdout)![0]
  }

  /** Another paired device, calling the backend directly. */
  async otherDevice(name: string) {
    const api = `http://127.0.0.1:${this.apiPort}`
    const paired = await fetch(`${api}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: await this.pairingCode(), name }) })
    const { token } = await paired.json() as { token: string }
    return async (method: string, path: string, body?: object) => {
      const answer = await fetch(api + path, { method, headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) }), text = await answer.text()
      return text ? JSON.parse(text) : null
    }
  }

  async stop() {
    await Promise.all([end(this.web), end(this.api)])
    await this.hermes.destroy()
    await this.model.close()
    rmSync(this.dataDir, { recursive: true, force: true })
  }

  private get env() {
    return { ...process.env, WORKFORCE_PORT: String(this.apiPort), WORKFORCE_DATA_DIR: this.dataDir, WORKFORCE_HERMES_BIN: this.hermes.bin, WORKFORCE_ORIGINS: this.url, WORKFORCE_LOG_LEVEL: 'silent', WORKFORCE_PLANS: 'ask' }
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)) })
  })
}

type Started = ChildProcess & { said?: string }

function start(args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }): Started {
  const child: Started = spawn(process.execPath, args, { ...options, stdio: ['ignore', 'ignore', 'pipe'] })
  child.said = ''
  child.stderr!.on('data', d => { child.said = (child.said + d).slice(-2000) })
  return child
}

async function answers(url: string, child: Started) {
  for (const deadline = Date.now() + 30_000; Date.now() < deadline; await new Promise(r => setTimeout(r, 100))) {
    if (child.exitCode !== null) throw new Error(`${url} exited: ${child.said}`)
    if (await fetch(url).then(r => r.ok, () => false)) return
  }
  throw new Error(`${url} did not answer: ${child.said}`)
}

async function end(child?: ChildProcess) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const gone = new Promise(r => child.once('exit', r))
  child.kill('SIGTERM')
  const force = setTimeout(() => child.kill('SIGKILL'), 5000)
  await gone
  clearTimeout(force)
}

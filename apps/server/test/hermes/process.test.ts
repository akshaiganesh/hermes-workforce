import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { startFakeModel, type FakeModel } from '../support/fake-model.ts'
import { HermesSandbox } from '../support/sandbox.ts'
import { until } from '../support/until.ts'

/** The program as it really runs: its own process, the pairing command, and the example client. */
const root = join(import.meta.dirname, '../..'), tsx = join(root, '../../node_modules/.bin/tsx'), run = promisify(execFile)
let model: FakeModel, hermes: HermesSandbox, server: ChildProcess, env: NodeJS.ProcessEnv, dataDir: string, log = ''

beforeAll(async () => {
  model = await startFakeModel()
  hermes = await new HermesSandbox({ modelUrl: model.url }).start()
  const port = await new Promise<number>(r => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => r(p)) }) })
  dataDir = mkdtempSync(join(tmpdir(), 'wf-process-'))
  env = { PATH: process.env.PATH, HOME: hermes.home, WORKFORCE_PORT: String(port), WORKFORCE_DATA_DIR: join(dataDir, 'data'), WORKFORCE_HERMES_BIN: hermes.bin, WORKFORCE_URL: `http://127.0.0.1:${port}` }
  server = spawn(tsx, ['src/main.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  for (const stream of [server.stdout!, server.stderr!]) stream.on('data', d => { log += d })
  await until(() => fetch(`${env.WORKFORCE_URL}/readyz`).then(r => r.ok, () => false), 20_000)
})
afterAll(async () => { server?.kill('SIGKILL'); await hermes?.destroy(); await model?.close(); rmSync(dataDir, { recursive: true, force: true }) })

test('pairs with the printed code, chats through the example client, logs no secrets, and stops cleanly', async () => {
  const code = /[A-Z2-9]{4}-[A-Z2-9]{4}/.exec((await run(tsx, ['src/cli/pair.ts'], { cwd: root, env })).stdout)![0]
  const { stdout } = await run(tsx, ['examples/chat.ts', code, 'hello from outside'], { cwd: root, env, timeout: 20_000 })
  expect(stdout).toContain('Echo: hello from outside'); expect(stdout).toContain('[completed]')
  expect(log).toContain('/api/agents')
  expect(log).not.toMatch(/Bearer|hello from outside|hermes-gateway-ticket/); expect(log).not.toContain(code)
  const exit = new Promise(r => server.once('exit', r))
  server.kill('SIGTERM')
  expect(await exit).toBe(0)
})

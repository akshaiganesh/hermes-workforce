/** `npm run lab`: the app with a throwaway Hermes to click through. It has the guard, the whole team and a scripted stand-in
 *  for the AI model, costs nothing and cannot reach your own Hermes. Everything is deleted when it stops. */
import { createServer } from 'node:net'
import { createInterface } from 'node:readline'
import { ScriptedModel } from '../../server/test/support/scripted-model.ts'
import { requireSeparate } from '../../server/test/support/separate.ts'
import { Stack } from './e2e/stack.ts'

const web = Number(process.env.WORKFORCE_LAB_PORT ?? 8891), ports = { web, api: web - 1 }

const model = new ScriptedModel()
model.pace = 40
model.otherwise = ({ agent, system, prompt }) => ({ text: /You name chat sessions/.test(system + prompt) ? 'Practice chat'
  : `This is a **scripted practice answer** from ${agent === 'default' ? 'Main Hermes' : agent || 'the agent'}, not a real AI model.\n\n- Nothing here costs money.\n- Nothing here reaches your own Hermes.` })

const isFree = (port: number) => new Promise<boolean>(resolve => {
  const server = createServer().once('error', () => resolve(false)).listen(port, '127.0.0.1', () => server.close(() => resolve(true)))
})
function fail(error: unknown): never { console.error(`\n  ${error instanceof Error ? error.message : error}\n`); process.exit(1) }

let stack: Stack | undefined, stopping = false
/** Ctrl+C may come while it is still starting: then `start` finishes first and everything is removed after it. */
async function stop() {
  if (stopping) return
  stopping = true
  if (!stack) return
  console.log('\n  Stopping and deleting the practice Hermes…')
  await stack.stop()
  process.exit(0)
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => void stop().catch(fail))

try {
  requireSeparate({ hermesHome: '/tmp/hermes-sbx-new', hermesBin: '/tmp/hermes-sbx-new/hermes', dataDir: '/tmp/wf-web-new', ports: Object.values(ports) })
  for (const port of Object.values(ports)) if (!await isFree(port)) throw new Error(`Port ${port} is already in use. Is the lab running in another terminal?`)
  console.log('\n  Starting a practice Hermes. This takes about 15 seconds…')
  stack = await Stack.start({ mode: 'dev', team: model, ports })
} catch (error) { if (stopping) process.exit(0); fail(error) }

const showCode = async () => console.log(`\n  Pairing code:  ${await stack!.pairingCode()}   (once, for 10 minutes. Press Enter for a new one)`)
if (stopping) { stopping = false; await stop() }
console.log(`\n  Practice app:  ${stack.url}\n  Its Hermes:    ${stack.hermes.root}  (separate from yours, deleted at the end)`)
await showCode()
console.log('  Stop:          Ctrl+C\n')
createInterface({ input: process.stdin }).on('line', () => void showCode().catch(error => console.error(error)))

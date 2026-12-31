import { loadConfig } from './config.ts'
import { buildServer } from './server.ts'

const server = await buildServer(loadConfig())
await server.listen()

let stopping = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  if (stopping) return
  stopping = true
  setTimeout(() => process.exit(1), 10_000).unref()
  void server.close().then(() => process.exit(0))
})

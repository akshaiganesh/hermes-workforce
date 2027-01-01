/** Writes docs/openapi.json from the routes themselves. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildServer } from '../server.ts'

const server = await buildServer({ host: '127.0.0.1', port: 0, dataDir: ':memory:', hermesBin: '/bin/false', origins: [], logLevel: 'silent', plans: 'ask', browser: null })
await server.app.ready()
writeFileSync(join(import.meta.dirname, '../../../../docs/openapi.json'), JSON.stringify(server.app.swagger(), null, 2) + '\n')
await server.close()

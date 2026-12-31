/** Prints a one-time pairing code. Works while the server runs: both use the same database. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Auth } from '../auth.ts'
import { loadConfig } from '../config.ts'
import { openDatabase } from '../db.ts'

const { dataDir } = loadConfig()
mkdirSync(dataDir, { recursive: true, mode: 0o700 })
console.log(`\n  Pairing code:  ${new Auth(openDatabase(join(dataDir, 'workforce.db'))).createCode()}\n\n  Works once, for 10 minutes. Enter it in the app on the new device.\n`)

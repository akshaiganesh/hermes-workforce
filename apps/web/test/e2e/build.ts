import { join } from 'node:path'
import { build } from 'vite'

/** The tests run against the production build. */
export default async function () { await build({ root: join(import.meta.dirname, '../..'), logLevel: 'warn' }) }

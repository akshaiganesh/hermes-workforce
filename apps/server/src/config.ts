import { homedir } from 'node:os'
import { join } from 'node:path'
import { findEngine, type Engine } from './browser/sandbox.ts'

export interface Config {
  host: string; port: number
  /** Holds the database; ':memory:' in tests. */
  dataDir: string
  hermesBin: string
  /** Other addresses on this computer the web app is opened at, such as Vite's. */
  origins: string[]
  logLevel: string
  /** `auto`: a task that Main Hermes writes starts once the guard has looked at it. `ask`: every plan waits for the user first. */
  plans: Plans
  /** The built web app, when this server also gives out its pages. */
  webDir?: string | undefined
  /** The browser for the specialists. Null: there is none, or it is switched off. */
  browser: Engine | null
}
export type Plans = 'auto' | 'ask'

export function loadConfig(env = process.env): Config {
  const port = Number(env.WORKFORCE_PORT ?? 8790)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('WORKFORCE_PORT must be a port number')
  const origins = (env.WORKFORCE_ORIGINS ?? '').split(',').map(o => o.trim()).filter(Boolean).map(o => new URL(o).origin)
  const away = origins.find(o => !['localhost', '127.0.0.1'].includes(new URL(o).hostname))
  if (away) throw new Error(`WORKFORCE_ORIGINS may only name this computer, not ${away}: the app has no sign-in, so anyone who reached it could run commands through Hermes`)
  return {
    port, origins, host: '127.0.0.1', // never the network
    dataDir: env.WORKFORCE_DATA_DIR ?? join(homedir(), '.local/share/hermes-workforce'),
    hermesBin: env.WORKFORCE_HERMES_BIN ?? join(homedir(), '.local/bin/hermes'),
    webDir: env.WORKFORCE_WEB_DIR || undefined,
    logLevel: env.WORKFORCE_LOG_LEVEL ?? 'info',
    plans: env.WORKFORCE_PLANS === 'ask' ? 'ask' : 'auto',
    browser: env.WORKFORCE_BROWSER === 'off' ? null : findEngine(env),
  }
}

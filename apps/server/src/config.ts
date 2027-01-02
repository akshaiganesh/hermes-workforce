import { existsSync } from 'node:fs'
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
  /** The address Tailscale Serve gives this app, and the one Tailscale account that may use it. */
  tailnet?: { origin: string; user: string } | undefined
  logLevel: string
  /** `auto`: a task that Main Hermes writes starts once the guard has looked at it. `ask`: every plan waits for the user first. */
  plans: Plans
  /** The built web app, when this server also gives out its pages. */
  webDir?: string | undefined
  /** The browser for the specialists. Null: there is none, or it is switched off. */
  browser: Engine | null
}
export type Plans = 'auto' | 'ask'

/** The app was called hermes-workforce before. Who has that folder keeps using it. */
export const DATA_FOLDERS = ['hermes-workforce', 'cluster'].map(name => join(homedir(), '.local/share', name)) as [string, string]

export function loadConfig(env = process.env): Config {
  const port = Number(env.WORKFORCE_PORT ?? 8790)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('WORKFORCE_PORT must be a port number')
  const origins = (env.WORKFORCE_ORIGINS ?? '').split(',').map(o => o.trim()).filter(Boolean).map(o => new URL(o).origin)
  const away = origins.find(o => !['localhost', '127.0.0.1'].includes(new URL(o).hostname))
  if (away) throw new Error(`WORKFORCE_ORIGINS may only name this computer, not ${away}: the app has no sign-in, so anyone who reached it could run commands through Hermes`)
  const address = env.WORKFORCE_TAILNET_URL, user = env.WORKFORCE_TAILNET_USER?.trim().toLowerCase()
  if (!address !== !user) throw new Error('WORKFORCE_TAILNET_URL and WORKFORCE_TAILNET_USER belong together: without the account anyone in the tailnet could run commands through Hermes')
  const at = address ? new URL(address) : undefined
  if (at && (at.protocol !== 'https:' || !at.hostname.endsWith('.ts.net'))) throw new Error('WORKFORCE_TAILNET_URL must be the https address that `tailscale serve status` shows')
  return {
    port, origins, tailnet: at && user ? { origin: at.origin, user } : undefined, host: '127.0.0.1', // never the network: Tailscale Serve brings in what comes from the tailnet
    dataDir: env.WORKFORCE_DATA_DIR ?? DATA_FOLDERS.find(existsSync) ?? DATA_FOLDERS[1],
    hermesBin: env.WORKFORCE_HERMES_BIN ?? join(homedir(), '.local/bin/hermes'),
    webDir: env.WORKFORCE_WEB_DIR || undefined,
    logLevel: env.WORKFORCE_LOG_LEVEL ?? 'info',
    plans: env.WORKFORCE_PLANS === 'ask' ? 'ask' : 'auto',
    browser: env.WORKFORCE_BROWSER === 'off' ? null : findEngine(env),
  }
}

import { homedir } from 'node:os'
import { join } from 'node:path'

export interface Config {
  host: string; port: number
  /** Holds the database; ':memory:' in tests. */
  dataDir: string
  hermesBin: string
  /** Addresses the web app is opened at, besides this computer itself. */
  origins: string[]
  logLevel: string
}

export function loadConfig(env = process.env): Config {
  const port = Number(env.WORKFORCE_PORT ?? 8790)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('WORKFORCE_PORT must be a port number')
  const origins = (env.WORKFORCE_ORIGINS ?? '').split(',').map(o => o.trim()).filter(Boolean).map(o => new URL(o).origin)
  return {
    port, origins, host: '127.0.0.1', // never the network directly: remote access goes through Tailscale
    dataDir: env.WORKFORCE_DATA_DIR ?? join(homedir(), '.local/share/hermes-workforce'),
    hermesBin: env.WORKFORCE_HERMES_BIN ?? join(homedir(), '.local/bin/hermes'),
    logLevel: env.WORKFORCE_LOG_LEVEL ?? 'info',
  }
}

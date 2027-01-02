/** Stops a test environment that would touch the user's own Hermes, app data or running app. */
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { DATA_FOLDERS, loadConfig } from '../../src/config.ts'

export interface Places { hermesHome: string; hermesBin: string; dataDir: string; ports: number[] }

const own = loadConfig({}), HERMES = join(homedir(), '.hermes'), WEB_PORT = 8791

/** Where a path really leads, also when its last parts do not exist yet. */
function real(path: string): string {
  const full = resolve(path)
  try { return realpathSync(full) } catch { return full === dirname(full) ? full : join(real(dirname(full)), basename(full)) }
}
const within = (inner: string, outer: string) => `${real(inner)}${sep}`.startsWith(`${real(outer)}${sep}`)
const overlap = (a: string, b: string) => within(a, b) || within(b, a)

export function requireSeparate(places: Places) {
  const refuse = (what: string) => { throw new Error(`Refused to start: ${what}. Nothing was started or changed.`) }
  if (overlap(places.hermesHome, HERMES)) refuse(`the Hermes home ${places.hermesHome} is your real Hermes`)
  if (within(places.hermesBin, HERMES) || real(places.hermesBin) === real(own.hermesBin)) refuse(`${places.hermesBin} is your real Hermes program`)
  if (DATA_FOLDERS.some(own => overlap(places.dataDir, own)) || overlap(places.dataDir, HERMES)) refuse(`the data folder ${places.dataDir} is your own`)
  for (const port of places.ports) if (port === own.port || port === WEB_PORT) refuse(`port ${port} belongs to your own app`)
}

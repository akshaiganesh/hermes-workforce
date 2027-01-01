/** What the guard files should be, and what is on disk. None of this trusts anything an agent or the guard says. */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

export const GUARD = 'workforce-guard'
export const GUARD_FOLDER = join(import.meta.dirname, '../../../../guard', GUARD)
/** What an agent of the team can be given, and what its results look like. There is nothing else to give. */
export interface Permissions { web: boolean; todo: boolean; memory: boolean; result: 'leads' | 'decisions' | 'drafts' | 'findings' }
/** Main Hermes and the three specialists that are always there. The guard reads the same file. */
export const TEAM: { main: string; specialists: string[]; permissions: Record<string, Permissions>; roles: Record<string, string> } = JSON.parse(readFileSync(join(GUARD_FOLDER, 'team.json'), 'utf8'))

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
/** Links count as files, so replacing one with a link is noticed. Python's cache is skipped. */
function filesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap(e => e.name === '__pycache__' ? [] : e.isDirectory() ? filesIn(join(folder, e.name)) : [join(folder, e.name)])
}

/** The same value the guard computes for the code it loaded. Null when the folder cannot be read. */
export function guardDigest(folder: string): string | null {
  try {
    const lines = filesIn(folder).map(path => [relative(folder, path), path] as const).sort(([a], [b]) => a < b ? -1 : 1)
    return sha(lines.map(([name, path]) => `${name}\0${sha(readFileSync(path))}\n`).join(''))
  } catch { return null }
}
/** When the guard was last touched. The kernel sets this time and it cannot be set back; moving the folder counts too. */
export function lastTouched(folder: string): number { return Math.max(statSync(folder).ctimeMs, ...filesIn(folder).map(p => statSync(p).ctimeMs)) }
/** Hermes makes its socket when it starts. The creation time cannot be changed without making a new socket. */
export function gatewayStarted(home: string): number | null { try { return statSync(join(home, 'gateway.sock')).birthtimeMs } catch { return null } }

export const homeOf = (home: string, agent: string) => agent === TEAM.main ? home : join(home, 'profiles', agent)
export const guardOf = (home: string, agent: string) => join(homeOf(home, agent), 'plugins', GUARD)
/** Changes whenever a guard or settings file changes. Cheap enough to read every second. */
export function signature(home: string, agents: string[]): string {
  const stamp = (path: string) => { try { const s = statSync(path); return `${s.ino}:${s.ctimeMs}:${s.size}` } catch { return '-' } }
  return [join(home, 'gateway.sock'), ...agents.flatMap(a => { const g = guardOf(home, a); let files: string[] = []; try { files = filesIn(g) } catch { /* missing: the stamp says so */ } return [g, join(homeOf(home, a), 'config.yaml'), ...files] })].map(stamp).join('|')
}

/** How this browser shows the app. Written only when the user changes something here, never sent anywhere, and no secret. */
import { useSyncExternalStore } from 'react'

export interface Prefs { theme: 'system' | 'light' | 'dark'; compact: boolean; /** Of the sidebar. */ width: number; /** Underline wrong words while writing. */ spelling: boolean; /** Enter begins a new line, and Ctrl or Command with Enter sends. */ ctrlSends: boolean; /** Ids at the top of the sidebar. Null: the leader alone. */ pinned: string[] | null; hidden: string[]; /** Faces that the user chose, by the id of the agent. */ looks: Record<string, { shape: string; colour: string }> }
const KEY = 'workforce.look', NONE: Prefs = { theme: 'system', compact: false, width: 280, spelling: true, ctrlSends: false, pinned: null, hidden: [], looks: {} }
/** The narrowest and the widest sidebar. */
export const WIDTHS = [240, 420] as const
export const widthIn = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(WIDTHS[1], Math.max(WIDTHS[0], value))) : NONE.width
const ids = (value: unknown) => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null

const isOne = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** Without a prototype, so that no name of an agent finds something that is not there. */
const looks = (value: unknown): Prefs['looks'] => Object.assign(Object.create(null), Object.fromEntries(Object.entries(isOne(value) ? value : {}).flatMap(([id, l]) => isOne(l) && typeof l.shape === 'string' && typeof l.colour === 'string' ? [[id, { shape: l.shape, colour: l.colour }]] : [])))

function load(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Prefs, unknown>>
    return { theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system', compact: saved.compact === true, width: widthIn(saved.width), spelling: saved.spelling !== false, ctrlSends: saved.ctrlSends === true, pinned: ids(saved.pinned), hidden: ids(saved.hidden) ?? [], looks: looks(saved.looks) }
  } catch { return NONE } // blocked or damaged storage only costs the look
}
let now = NONE
const listeners = new Set<() => void>()
function show(prefs: Prefs) { now = prefs; document.documentElement.style.colorScheme = prefs.theme === 'system' ? '' : prefs.theme; for (const l of listeners) l() }

/** Once, before the first drawing. Other tabs follow. */
export function startPrefs() { show(load()); window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) show(load()) }) }
export function setPrefs(change: Partial<Prefs>) {
  const next = { ...now, ...change }
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* it holds until the page is closed */ }
  show(next)
}
/** Whoever pairs next must not see which agents the last one had. */
export function forgetPlaces() { if (now.pinned || now.hidden.length || Object.keys(now.looks).length) setPrefs({ pinned: null, hidden: [], looks: {} }) }
/** Null: back to the face that follows from the id. */
export function setLook(id: string, look: Prefs['looks'][string] | null) { setPrefs({ looks: looks({ ...now.looks, [id]: look }) }) }
export const usePrefs = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => now, () => NONE)

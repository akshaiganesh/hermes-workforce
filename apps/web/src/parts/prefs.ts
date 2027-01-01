/** How this browser shows the app. Written only when the user changes something here, never sent anywhere, and no secret. */
import { useSyncExternalStore } from 'react'

export interface Prefs { theme: 'system' | 'light' | 'dark'; compact: boolean; /** Ids at the top of the sidebar. Null: the first three agents of the team. */ pinned: string[] | null; hidden: string[] }
const KEY = 'workforce.look', NONE: Prefs = { theme: 'system', compact: false, pinned: null, hidden: [] }
const ids = (value: unknown) => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null

function load(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Prefs, unknown>>
    return { theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system', compact: saved.compact === true, pinned: ids(saved.pinned), hidden: ids(saved.hidden) ?? [] }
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
export function forgetPlaces() { if (now.pinned || now.hidden.length) setPrefs({ pinned: null, hidden: [] }) }
export const usePrefs = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => now, () => NONE)

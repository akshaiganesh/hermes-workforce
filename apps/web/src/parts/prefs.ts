/** How this browser shows the app. Written only when the user changes something here, never sent anywhere, and no secret. */
import { useSyncExternalStore } from 'react'

export interface Prefs { theme: 'system' | 'light' | 'dark'; compact: boolean; /** Of the sidebar. */ width: number; /** Underline wrong words while writing. */ spelling: boolean; /** Enter begins a new line, and Ctrl or Command with Enter sends. */ ctrlSends: boolean; /** Ids at the top of the sidebar. Null: the leader alone. */ pinned: string[] | null; hidden: string[]; /** Faces that the user chose, by the id of the agent. */ looks: Record<string, { shape: string; colour: string }>; /** Small pictures the user chose instead of a face. */ photos: Record<string, string>; /** Who has something the user has not looked at. */ unread: string[]; /** Messages of the computer when a Bot is done. */ notify: boolean }
const KEY = 'workforce.look', NONE: Prefs = { theme: 'system', compact: false, width: 280, spelling: true, ctrlSends: false, pinned: null, hidden: [], looks: {}, photos: {}, unread: [], notify: false }
/** The narrowest and the widest sidebar. */
export const WIDTHS = [240, 420] as const
export const widthIn = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(WIDTHS[1], Math.max(WIDTHS[0], value))) : NONE.width
const ids = (value: unknown) => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null

const isOne = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** Without a prototype, so that no name of an agent finds something that is not there. */
const looks = (value: unknown): Prefs['looks'] => Object.assign(Object.create(null), Object.fromEntries(Object.entries(isOne(value) ? value : {}).flatMap(([id, l]) => isOne(l) && typeof l.shape === 'string' && typeof l.colour === 'string' ? [[id, { shape: l.shape, colour: l.colour }]] : [])))
const photos = (value: unknown): Prefs['photos'] => Object.assign(Object.create(null), Object.fromEntries(Object.entries(isOne(value) ? value : {}).filter(([, p]) => typeof p === 'string' && /^data:image\/(webp|png|jpeg);/.test(p))))

function load(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Prefs, unknown>>
    return { theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system', compact: saved.compact === true, width: widthIn(saved.width), spelling: saved.spelling !== false, ctrlSends: saved.ctrlSends === true, pinned: ids(saved.pinned), hidden: ids(saved.hidden) ?? [], looks: looks(saved.looks), photos: photos(saved.photos), unread: ids(saved.unread) ?? [], notify: saved.notify === true }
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
/** Null: back to the face that follows from the id. */
export function setLook(id: string, look: Prefs['looks'][string] | null) { setPrefs({ looks: looks({ ...now.looks, [id]: look }), photos: photos({ ...now.photos, [id]: null }) }) }
export const setPhoto = (id: string, photo: string) => setPrefs({ photos: photos({ ...now.photos, [id]: photo }) })
export const markUnread = (key: string) => { if (!now.unread.includes(key)) setPrefs({ unread: [...now.unread, key] }) }
export const markRead = (key: string) => { if (now.unread.includes(key)) setPrefs({ unread: now.unread.filter(k => k !== key) }) }
export const usePrefs = () => useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l) } }, () => now, () => NONE)

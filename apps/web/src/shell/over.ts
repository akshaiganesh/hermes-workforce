/** What can lie over the whole app. Pages and menus ask for it; the frame draws it. */
import { createContext } from 'react'

export type Over = 'search' | 'keys' | 'settings' | 'group' | 'bot' | 'about'
export const OverContext = createContext<(what: Over) => void>(() => undefined)

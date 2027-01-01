import { useCallback, useSyncExternalStore } from 'react'

/** The same widths as in the styles. */
export const PHONE = '(max-width: 640px)', NARROW = '(max-width: 1100px)'
export function useMedia(query: string): boolean {
  const listen = useCallback((changed: () => void) => { const m = matchMedia(query); m.addEventListener('change', changed); return () => m.removeEventListener('change', changed) }, [query])
  return useSyncExternalStore(listen, () => matchMedia(query).matches)
}

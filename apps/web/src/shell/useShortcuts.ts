import { useEffect, useRef } from 'react'

/** `find` says what a key does, or nothing. While a dialog or a menu is open, the keys belong to it. */
export function useShortcuts(find: (e: KeyboardEvent) => (() => void) | undefined) {
  const latest = useRef(find)
  latest.current = find
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open], [role=menu], [role=dialog]')) return
      const act = latest.current(e)
      if (act) { e.preventDefault(); act() }
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])
}

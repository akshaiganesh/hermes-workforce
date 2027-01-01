import { useEffect, useLayoutEffect, useRef } from 'react'

const NEAR = 80
/** Keeps the newest line of a conversation in sight while the user is at the end, and leaves the page alone while they read further up. */
export function useBottom<T extends HTMLElement>(content: unknown) {
  const end = useRef<T>(null), follow = useRef(true)
  useEffect(() => {
    const page = end.current!.closest('main')!, look = () => { follow.current = page.scrollHeight - page.scrollTop - page.clientHeight < NEAR }
    page.addEventListener('scroll', look, { passive: true })
    // Cards arrive later than the messages. Whoever is busy in a card is not moved.
    const words = end.current!.parentElement!, grown = new ResizeObserver(() => { if (follow.current && !words.contains(document.activeElement)) page.scrollTop = page.scrollHeight })
    grown.observe(words)
    return () => { page.removeEventListener('scroll', look); grown.disconnect() }
  }, [])
  useLayoutEffect(() => { const page = end.current?.closest('main'); if (page && follow.current) page.scrollTop = page.scrollHeight }, [content])
  return end
}

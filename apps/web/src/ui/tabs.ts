import type { KeyboardEvent } from 'react'

/** For a row of tabs: the arrow keys, Home and End go to another one and open it. */
export function onTabKey(e: KeyboardEvent<HTMLElement>) {
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')], now = all.indexOf(document.activeElement as HTMLElement)
  const to = e.key === 'ArrowRight' ? now + 1 : e.key === 'ArrowLeft' ? now - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null
  if (to === null || now < 0) return
  e.preventDefault(); const tab = all.at(to % all.length)!; tab.focus(); tab.click()
}

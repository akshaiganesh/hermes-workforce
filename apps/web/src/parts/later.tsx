/** A short word at the bottom of the page about what just happened, such as "Copied". */
import { useEffect, useState } from 'react'
import ui from '../ui/ui.module.css'

const TOLD = 'later'
export const tell = (words: string) => void window.dispatchEvent(new CustomEvent(TOLD, { detail: words }))

/** Stands once in the frame. Inside an open dialog a second one is needed: everything outside is hidden behind it. */
export function LaterPlace() {
  const [words, say] = useState('')
  useEffect(() => {
    let timer = 0
    const hear = (e: Event) => { say((e as CustomEvent<string>).detail); clearTimeout(timer); timer = window.setTimeout(() => say(''), 2400) }
    window.addEventListener(TOLD, hear)
    return () => { clearTimeout(timer); window.removeEventListener(TOLD, hear) }
  }, [])
  return <div role="status" className={ui.toastPlace}>{words && <div className={ui.toast}>{words}</div>}</div>
}

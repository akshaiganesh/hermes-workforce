/** Tells the user that a Bot is done or needs them while they look elsewhere: a dot in the list and, if they want it, a message of the computer. */
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { AgentState } from '@workforce/protocol'
import { useAgents } from '../api/queries.ts'
import { draftAt } from '../parts/places.ts'
import { markRead, markUnread, usePrefs } from '../parts/prefs.ts'

export function News() {
  const agents = useAgents().data, { notify } = usePrefs(), { pathname } = useLocation(), go = useNavigate(), before = useRef(new Map<string, AgentState>())
  const here = /^\/(chats|groups)\/([^/]+)/.exec(pathname), key = here && (here[1] === 'groups' ? `group:${decodeURIComponent(here[2]!)}` : decodeURIComponent(here[2]!))
  // Whoever opens a chat has seen it, also when they only come back to the window.
  useEffect(() => {
    if (!key) return
    const seen = () => { if (!document.hidden) markRead(key) }
    seen(); document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [key])
  useEffect(() => {
    for (const a of agents ?? []) {
      const was = before.current.get(a.id); before.current.set(a.id, a.status)
      const done = was === 'busy' && a.status === 'available', needs = was !== undefined && was !== 'waiting' && a.status === 'waiting'
      if (!done && !needs || key === a.id && !document.hidden) continue
      markUnread(a.id)
      if (!notify || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted') continue
      try { const n = new Notification(a.name, { body: needs ? 'Needs your answer' : 'Is done', tag: a.id }); n.onclick = () => { window.focus(); void go(draftAt(a.id)); n.close() } } catch { /* phones allow it only for installed apps */ }
    }
  }, [agents, key, notify, go])
  return null
}

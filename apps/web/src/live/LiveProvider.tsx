import { createContext, use, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ServerEvent } from '@workforce/protocol'
import { LiveConnection } from './connection.ts'
import { OpenConversation } from './conversation.ts'
import { Refresher } from './refresh.ts'

const Context = createContext<LiveConnection | null>(null)

/** Keeps one live link open while the app is shown, and reloads what is on screen whenever events may have been missed. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [live] = useState(() => new LiveConnection({
    open: () => new WebSocket('/api/events'),
    onReady: () => void client.invalidateQueries(),
  }))

  useEffect(() => {
    const refresher = new Refresher(client), quiet = live.onEvent(refresher.hear)
    const wake = () => { if (document.visibilityState === 'visible') live.wake() }
    live.start()
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
      quiet(); refresher.stop()
      live.stop()
    }
  }, [live, client])

  return <Context value={live}>{children}</Context>
}

function useConnection() {
  const live = use(Context)
  if (!live) throw new Error('Live updates need a LiveProvider')
  return live
}

export function useLive() {
  const live = useConnection()
  return { ...useSyncExternalStore(live.subscribe, live.getState), retryNow: () => live.retryNow() }
}

/** Every event from the backend, for as long as the component is shown. Pass a function that stays the same between renders. */
export function useLiveEvents(listener: (event: ServerEvent) => void) {
  const live = useConnection()
  useEffect(() => live.onEvent(listener), [live, listener])
}

/** One conversation, live. `reloadMessages` must stay the same between renders. */
export function useOpenConversation(agentId: string, id: string, reloadMessages: () => Promise<unknown>) {
  const live = useConnection()
  const conversation = useMemo(() => new OpenConversation(live, agentId, id, { reloadMessages }), [live, agentId, id, reloadMessages])
  return useSyncExternalStore(conversation.subscribe, conversation.getSnapshot)
}

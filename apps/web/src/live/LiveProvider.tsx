import { createContext, use, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, isNotPaired } from '../api/client.ts'
import { keys } from '../api/queries.ts'
import { LiveConnection } from './connection.ts'

const Context = createContext<LiveConnection | null>(null)

/** Keeps one live link open while the app is shown, and reloads what is on screen whenever events may have been missed. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [live] = useState(() => new LiveConnection({
    open: () => new WebSocket('/api/events'),
    isPaired: () => api.me().then(() => true, error => !isNotPaired(error)),
    onReady: () => void client.invalidateQueries(),
  }))

  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') live.retryNow() }
    const unsubscribe = live.subscribe(() => { if (live.state.link === 'unpaired') void client.invalidateQueries({ queryKey: keys.me }) })
    live.start()
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
      unsubscribe()
      live.stop()
    }
  }, [live, client])

  return <Context value={live}>{children}</Context>
}

export function useLive() {
  const live = use(Context)
  if (!live) throw new Error('useLive needs a LiveProvider')
  return { ...useSyncExternalStore(live.subscribe, live.getState), retryNow: () => live.retryNow() }
}

import { Navigate, useLocation } from 'react-router'
import { isNotPaired } from '../api/client.ts'
import { useMe } from '../api/queries.ts'
import { LiveProvider } from '../live/LiveProvider.tsx'
import { Button } from '../ui/Button.tsx'
import { Loading } from '../ui/Loading.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Shell } from './Shell.tsx'

/** Decides what an address leads to: the app, pairing, or the reason neither is possible. */
export function PairedOnly() {
  const me = useMe(), location = useLocation()
  if (isNotPaired(me.error)) return <Navigate to="/pair" replace state={{ from: location }} />
  if (me.data) return <LiveProvider><Shell /></LiveProvider>
  if (me.isPending) return <Loading />
  return (
    <main className="alone">
      <h1>Not connected</h1>
      <Notice kind="error">{me.error.message} This page keeps trying.</Notice>
      <Button onClick={() => void me.refetch()}>Retry now</Button>
    </main>
  )
}

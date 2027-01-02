import { useMe } from '../api/queries.ts'
import { LiveProvider } from '../live/LiveProvider.tsx'
import { Button } from '../ui/Button.tsx'
import { Loading } from '../ui/Loading.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Shell } from './Shell.tsx'

/** The app, or the reason it cannot be shown. */
export function Entrance() {
  const me = useMe()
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

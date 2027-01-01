import { useEffect, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Navigate, useLocation } from 'react-router'
import { keys, useMe, usePair } from '../../api/queries.ts'
import { Avatar } from '../../parts/Avatar.tsx'
import { forgetPlaces } from '../../parts/prefs.ts'
import { Button } from '../../ui/Button.tsx'
import { Field } from '../../ui/Field.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { deviceName } from './deviceName.ts'

export function PairPage() {
  const me = useMe(), pair = usePair(), client = useQueryClient(), { state } = useLocation()
  // Whoever pairs next must not see what the last device had loaded.
  useEffect(() => { client.removeQueries({ predicate: q => q.queryKey[0] !== keys.me[0] }); forgetPlaces() }, [client])

  if (me.isSuccess) return <Navigate to={state?.from ?? '/'} replace />
  if (me.isPending) return <Loading />

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    pair.mutate({ code: String(form.get('code')), name: String(form.get('name')) })
  }
  return (
    <main className="alone">
      <title>Pair this device – Workforce</title>
      <Avatar id="default" size={72} />
      <h1>Pair this device</h1>
      <p>On the computer running Hermes, open the project folder and run <code>npm run pair</code>. Enter the code it prints. A code works once, for 10 minutes.</p>
      <form onSubmit={submit}>
        <Field label="Pairing code" name="code" required maxLength={40} autoFocus autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder="ABCD-2345" />
        <Field label="Device name" name="name" required maxLength={60} defaultValue={deviceName(navigator.userAgent)} autoComplete="off" />
        {pair.error && <Notice kind="error">{pair.error.message}</Notice>}
        <Button kind="primary" type="submit" disabled={pair.isPending}>{pair.isPending ? 'Pairing…' : 'Pair this device'}</Button>
      </form>
    </main>
  )
}

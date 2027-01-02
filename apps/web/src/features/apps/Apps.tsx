/** The apps a Bot can work with. Signing in happens at the app itself, in a new tab; this window only waits for it. */
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { App, Connecting } from '@workforce/protocol'
import { api } from '../../api/client.ts'
import { keys, useAction, useApps, useToolServers } from '../../api/queries.ts'
import { AppLogo } from '../../parts/Connect.tsx'
import { LaterPlace, tell } from '../../parts/later.tsx'
import { Button, buttonLook } from '../../ui/Button.tsx'
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx'
import { errorText, Failed } from '../../ui/Empty.tsx'
import { Field } from '../../ui/Field.tsx'
import { Icon } from '../../ui/Icon.tsx'
import { Loading } from '../../ui/Loading.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { Switch } from '../../ui/Select.tsx'
import { useModal } from '../../ui/useModal.ts'
import css from './Apps.module.css'

const ALL = 'All', MINE = 'Connected', CHECK_MS = 2500

export function Apps({ onClose }: { onClose: () => void }) {
  const dialog = useModal(), { data, error, refetch } = useApps(), [words, setWords] = useState(''), [kind, setKind] = useState(ALL), wanted = words.toLowerCase().split(/\s+/).filter(Boolean)
  const apps = data ?? [], mine = apps.filter(a => a.accounts.length), kinds = [ALL, ...mine.length ? [MINE] : [], ...new Set(apps.map(a => a.category).filter(Boolean))], here = kinds.includes(kind) ? kind : ALL
  const found = apps.filter(a => (here === ALL || (here === MINE ? a.accounts.length > 0 : a.category === here)) && wanted.every(w => `${a.name} ${a.description} ${a.category}`.toLowerCase().includes(w)))
  return (
    <dialog ref={dialog} className={css.apps} aria-label="Connect apps" onCancel={e => { if (e.target === dialog.current) { e.preventDefault(); onClose() } }} onClick={e => { if (e.target === dialog.current) onClose() }}>
      <div className={css.frame}>
        <header><h2>Connect apps</h2><p>Your Bots can then work with them when you ask.</p><button type="button" className={css.close} aria-label="Close" title="Close" onClick={onClose}><Icon name="close" size={18} /></button></header>
        <div className={css.search}><Icon name="search" size={16} /><input aria-label="Search apps" placeholder="Search apps" value={words} onChange={e => setWords(e.target.value)} /></div>
        {kinds.length > 1 && <div className={css.kinds} role="group" aria-label="Kind">{kinds.map(k => <button key={k} type="button" aria-pressed={k === here} onClick={() => setKind(k)}>{k}</button>)}</div>}
        <div className={css.body}>
          {!data && (error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />)}
          <ul className={css.grid} aria-label="Apps">{found.map(a => <One key={a.id} app={a} />)}</ul>
          {data && !found.length && <p className={css.none} role="status">{apps.length ? 'No app with that name' : 'No apps are available right now'}</p>}
          {data && <Servers />}
        </div>
      </div>
      <LaterPlace />
    </dialog>
  )
}

function One({ app: a }: { app: App }) {
  const client = useQueryClient(), [now, set] = useState<Connecting>(), [leaving, leave] = useState<string>(), tab = useRef<Window | null>(null)
  const begin = useAction((_: null) => api.connectApp(a.id)), off = useAction((account: string) => api.disconnectApp(account), keys.apps)
  const check = useQuery({ queryKey: ['connecting', now?.id], queryFn: () => api.connecting(now!.id), enabled: now?.state === 'waiting', refetchInterval: CHECK_MS, gcTime: 0 }).data
  const state = check ?? now, done = state?.state
  useEffect(() => { if (done && done !== 'waiting') { set(undefined); void client.invalidateQueries({ queryKey: keys.apps }); tell(done === 'connected' ? `${a.name} is connected` : `${a.name} was not connected`) } }, [done, client, a.name])
  // The tab opens with the click itself: browsers refuse one that comes later.
  const connect = () => {
    const opened = tab.current = window.open('', '_blank'); if (opened) opened.opener = null
    begin.mutate(null, { onSuccess: c => { set(c); if (c.url && opened) opened.location.href = c.url; else opened?.close() }, onError: () => opened?.close() })
  }
  const waiting = state?.state === 'waiting', broken = a.accounts.some(x => !x.works)
  return (
    <li className={css.app}>
      <AppLogo id={a.id} name={a.name} plain={!a.logo} />
      <div className={css.words}><strong>{a.name}</strong><p>{waiting ? 'Waiting for you to sign in' : broken ? 'Sign in again to go on' : a.description}</p>{a.accounts.map(x => x.name && <small key={x.id}>{x.name}</small>)}{begin.error && <p role="alert" className={css.bad}>{errorText(begin.error)}</p>}</div>
      {waiting ? state.url ? <a className={buttonLook()} href={state.url} target="_blank" rel="noopener noreferrer">Open</a> : <span className="quiet">…</span>
        : a.accounts.length && !broken ? <button type="button" className={css.on} aria-label={`Disconnect ${a.name}`} title="Disconnect" onClick={() => leave(a.accounts[0]!.id)}><Icon name="check" size={16} /></button>
        : <Button aria-label={`Connect ${a.name}`} disabled={begin.isPending} onClick={connect}>{broken ? 'Sign in' : 'Connect'}</Button>}
      {leaving && <ConfirmDialog title={`Disconnect ${a.name}?`} action="Disconnect" busy={off.isPending} error={off.error ? errorText(off.error) : undefined} onClose={() => { off.reset(); leave(undefined) }} onConfirm={() => off.mutate(leaving, { onSuccess: () => leave(undefined) })}>Your Bots can no longer use it. Nothing in {a.name} is deleted.</ConfirmDialog>}
    </li>
  )
}

/** For people who have the address of a service that is not in the list. */
function Servers() {
  const { data } = useToolServers(), [open, setOpen] = useState(false), [name, setName] = useState(''), [address, setAddress] = useState('')
  const add = useAction((s: { name: string; address: string }) => api.addToolServer(s), keys.apps), turn = useAction(({ name, on }: { name: string; on: boolean }) => api.switchToolServer(name, on), keys.apps), remove = useAction((n: string) => api.removeToolServer(n), keys.apps), error = add.error ?? turn.error ?? remove.error
  return (
    <section className={css.own} aria-label="Added by address">
      {data?.length ? <><h3>Added by address</h3><ul>{data.map(s => <li key={s.name}><div className={css.words}><strong>{s.name}</strong><p>{s.address}</p></div><button type="button" className={css.icon} aria-label={`Remove ${s.name}`} title="Remove" disabled={remove.isPending} onClick={() => remove.mutate(s.name)}><Icon name="trash" /></button><Switch label={s.name} on={s.on} onChange={on => turn.mutate({ name: s.name, on })} /></li>)}</ul></> : null}
      {error && <Notice kind="error">{errorText(error)}</Notice>}
      {open ? (
        <form onSubmit={e => { e.preventDefault(); if (!add.isPending) add.mutate({ name: name.trim(), address: address.trim() }, { onSuccess: () => { setOpen(false); setName(''); setAddress('') } }) }}>
          <Field label="Name" value={name} maxLength={40} required onChange={e => setName(e.target.value)} /><Field label="Address" type="url" placeholder="https://" value={address} required hint="Add only a service that you trust. Your Bots can send it what you ask them to." onChange={e => setAddress(e.target.value)} />
          <div className={css.actions}><Button onClick={() => { add.reset(); setOpen(false) }}>Cancel</Button><Button kind="primary" type="submit" disabled={add.isPending || !name.trim() || !address.trim()}>{add.isPending ? 'Adding…' : 'Add'}</Button></div>
        </form>
      ) : data && <button type="button" className={css.more} onClick={() => setOpen(true)}>Not in the list? Add an app by its address</button>}
    </section>
  )
}

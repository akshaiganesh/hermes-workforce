/** An agent asks to connect something for what it was told to do: an app to sign in to, or something to add. Nothing happens without the user. */
import { useState } from 'react'
import type { ConnectRequest } from '@workforce/protocol'
import { api, logoAt } from '../api/client.ts'
import { keys, useAction, useApps } from '../api/queries.ts'
import { Button, buttonLook } from '../ui/Button.tsx'
import { errorText } from '../ui/Empty.tsx'
import { Field } from '../ui/Field.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Card, Row } from '../ui/Page.tsx'
import css from './Connect.module.css'

type Item = ConnectRequest['items'][number]
type Answer = { name?: string; accept: boolean; needs?: Record<string, string> }
const DONE: Partial<Record<Item['state'], string>> = { connected: 'Connected', skipped: 'Skipped', failed: 'Did not work' }

export function ConnectCard({ agentId, id, who, request: r, onBrowse }: { agentId: string; id: string; who: string; request: ConnectRequest; /** Opens the list of all apps. */ onBrowse: () => void }) {
  const answer = useAction((a: Answer) => api.answerConnect(agentId, id, { request: r.id, ...a }), keys.apps), open = r.items.filter(i => i.state === 'waiting')
  return (
    <Card label={`${who} asks to connect something`}>
      <p className={css.label}>{open.some(i => i.remove) ? 'Needs your OK' : 'Connect to go on'}</p>
      {r.items.map(i => <One key={i.name} item={i} busy={answer.isPending} onAnswer={a => answer.mutate({ name: i.name, ...a })} />)}
      {!r.items.length && <p>{who} suggests connecting {r.suggested.length ? r.suggested.join(', ') : 'an app'}.</p>}
      {answer.error && <Notice kind="error">{errorText(answer.error)}</Notice>}
      <Row>{!r.items.length && <Button kind="primary" onClick={onBrowse}>Choose an app</Button>}<Button disabled={answer.isPending} onClick={() => answer.mutate({ accept: false })}>{open.length ? 'Not now' : 'Go on'}</Button></Row>
    </Card>
  )
}

function One({ item: i, busy, onAnswer }: { item: Item; busy: boolean; onAnswer: (a: Answer) => void }) {
  const [needs, set] = useState<Record<string, string>>({}), missing = i.needs.some(n => n.required && !needs[n.name]?.trim()), filled = Object.fromEntries(Object.entries(needs).filter(([, v]) => v.trim()))
  const title = useApps(i.kind === 'app').data?.find(a => a.id === i.name)?.name ?? i.title
  return (
    <form className={css.one} onSubmit={e => { e.preventDefault(); if (!missing && !busy) onAnswer({ accept: true, ...(Object.keys(filled).length && { needs: filled }) }) }}>
      <div className={css.line}>
        <AppLogo id={i.name} name={title} plain={i.kind !== 'app'} />
        <div><strong>{title}</strong>{i.detail && <p>{i.detail}</p>}</div>
        {DONE[i.state] ? <span className="quiet">{DONE[i.state]}</span> : i.url ? <a className={buttonLook('primary')} href={i.url} target="_blank" rel="noopener noreferrer">Sign in</a> : <Button kind={i.remove ? 'danger' : 'primary'} type="submit" disabled={busy || missing}>{i.remove ? 'Remove' : i.kind === 'app' ? 'Connect' : 'Add'}</Button>}
      </div>
      {i.state === 'waiting' && !i.url && i.needs.map(n => <Field key={n.name} label={n.label} type={n.secret ? 'password' : 'text'} autoComplete="off" value={needs[n.name] ?? ''} onChange={e => set({ ...needs, [n.name]: e.target.value })} />)}
      {i.state === 'waiting' && i.runs && !i.remove && <p className={css.runs}>This adds software from <b>{i.runs}</b>. Add it only if you know it.</p>}
    </form>
  )
}

/** The picture of an app, or its first letter where there is none. */
export function AppLogo({ id, name, plain }: { id: string; name: string; plain?: boolean }) {
  const [broken, setBroken] = useState(false)
  return <span className={css.logo} aria-hidden="true">{plain || broken ? name.slice(0, 1).toUpperCase() : <img src={logoAt(id)} alt="" loading="lazy" onError={() => setBroken(true)} />}</span>
}

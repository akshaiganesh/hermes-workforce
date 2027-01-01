/** An agent's own browser: what it shows now, and taking it over, for example to sign in. What the user types there goes to the page only. */
import { useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { BrowserInput, BrowserState } from '@workforce/protocol'
import { api, pictureAt, screenAt } from '../api/client.ts'
import { keys, useAction, useBrowsers, useSetup } from '../api/queries.ts'
import { Button } from '../ui/Button.tsx'
import { Dialog } from '../ui/Dialog.tsx'
import { errorText } from '../ui/Empty.tsx'
import { Field } from '../ui/Field.tsx'
import { Notice } from '../ui/Notice.tsx'
import ui from '../ui/ui.module.css'
import { Avatar } from './Avatar.tsx'
import { DetailSection } from './DetailSection.tsx'
import css from './Details.module.css'

const siteOf = (url: string) => { try { return new URL(url).host || url } catch { return url } }
const NONE: Omit<BrowserState, 'agentId'> = { open: false, url: '', title: '', busy: null, yours: false, openedAt: null, signedInData: false, pictures: [] }

/** What its browser is doing, in words, and the window that shows it. */
export function useComputer(agentId: string, name: string) {
  const { data } = useBrowsers(), web = useSetup(agentId, agentId !== 'default').data?.web, [shown, show] = useState(false)
  const b = data?.browsers.find(x => x.agentId === agentId) ?? { agentId, ...NONE }
  const words = agentId === 'default' ? 'Uses the tools of this computer' : !data?.engine ? 'No browser is set up' : b.yours ? 'You are using it' : b.open ? siteOf(b.url) : web || b.signedInData ? 'Its browser is closed' : 'Has no web access'
  return { words, able: !!data?.engine && agentId !== 'default' && !!(web || b.open || b.signedInData), mood: b.busy ? 'working' as const : 'off' as const, open: () => show(true), window: shown && <Screen browser={b} name={name} onClose={() => show(false)} /> }
}
export function Computer({ agentId, name }: { agentId: string; name: string }) {
  const c = useComputer(agentId, name)
  return (
    <DetailSection title="Computer">
      <ul className={css.card}><li><button type="button" disabled={!c.able} onClick={c.open}><span className={css.words}><span>{name}'s browser</span><span>{c.words}</span></span><span className={css.screen}><Avatar id={agentId} size={24} mood={c.mood} /></span></button></li></ul>
      {c.window}
    </DetailSection>
  )
}

const KEYS = ['Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']
function Screen({ browser: b, name, onClose }: { browser: BrowserState; name: string; onClose: () => void }) {
  const [at, look] = useState(() => Date.now()), [address, setAddress] = useState(''), [forget, ask] = useState(false)
  const act = useAction((what: 'take' | 'give-back' | 'close' | 'forget') => what === 'forget' ? api.forgetBrowser(b.agentId) : api.browserAction(b.agentId, what), keys.browsers)
  const input = useAction((i: BrowserInput & { n: number }) => { const { n: _, ...rest } = i; return api.browserInput(b.agentId, rest as BrowserInput) }), send = (i: BrowserInput) => input.mutate({ ...i, n: Date.now() + Math.random() }, { onSettled: () => look(Date.now()) })
  useEffect(() => { if (!b.open) return; const t = setInterval(() => look(Date.now()), b.yours ? 700 : 1500); return () => clearInterval(t) }, [b.open, b.yours])
  const click = (e: MouseEvent<HTMLButtonElement>) => { const r = e.currentTarget.getBoundingClientRect(); if (b.yours && e.detail) send({ kind: 'click', x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }) }
  const key = (e: KeyboardEvent) => {
    if (!b.yours || e.ctrlKey || e.metaKey || e.altKey) return
    if (KEYS.includes(e.key)) { e.preventDefault(); e.stopPropagation(); send({ kind: 'key', key: e.key }) } else if (e.key.length === 1) { e.preventDefault(); send({ kind: 'text', text: e.key }) }
  }
  const error = act.error ?? input.error
  return (
    <Dialog title={`${name}'s browser`} busy={false} onClose={onClose} wide>
      <p className="quiet">{b.yours ? 'You are using it and the agent waits. Click into the picture, then type. What you type is not written down.' : b.open ? `${b.title || siteOf(b.url)}${b.busy ? ', the agent is using it now' : ''}` : 'Closed. It opens when the agent needs it, or when you take it over.'}</p>
      {b.yours && <form onSubmit={e => { e.preventDefault(); if (address.trim()) send({ kind: 'open', url: /^https?:/.test(address) ? address.trim() : `https://${address.trim()}` }) }}><Field label="Address" value={address} placeholder={b.url} onChange={e => setAddress(e.target.value)} /></form>}
      {b.open && <button type="button" className={css.live} data-yours={b.yours || undefined} aria-label={b.yours ? 'The page. Click and type here' : 'What the page shows'} onClick={click} onKeyDown={key} onPaste={e => { const text = e.clipboardData.getData('text'); if (b.yours && text) { e.preventDefault(); send({ kind: 'text', text }) } }} onWheel={e => { if (b.yours && Math.abs(e.deltaY) > 30 && !input.isPending) send({ kind: 'scroll', down: e.deltaY > 0 }) }}><img src={screenAt(b.agentId, at)} alt={b.title || 'The page'} draggable={false} /></button>}
      {!b.open && b.pictures[0] && <figure className={css.live}><img src={pictureAt(b.agentId, b.pictures[0])} alt="The last picture the agent took" /></figure>}
      {error && <Notice kind="error">{errorText(error)}</Notice>}
      {forget && <Notice kind="warning">This signs it out everywhere and deletes its pictures. <Button kind="danger" disabled={act.isPending} onClick={() => act.mutate('forget', { onSuccess: () => ask(false) })}>Forget everything</Button></Notice>}
      <div className={ui.actions}>
        {(b.signedInData || b.open) && <Button kind="danger" onClick={() => ask(true)}>Forget sign-ins</Button>}
        {b.open && <Button disabled={act.isPending} onClick={() => act.mutate('close')}>Close browser</Button>}
        <Button disabled={act.isPending} onClick={() => act.mutate(b.yours ? 'give-back' : 'take')}>{b.yours ? 'Give it back' : 'Take over'}</Button>
        <Button kind="primary" onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  )
}

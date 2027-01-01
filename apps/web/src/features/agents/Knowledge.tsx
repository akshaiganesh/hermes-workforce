/** What a Bot can do, what it is told and what it must not do. */
import { useId, useRef, useState } from 'react'
import type { AgentSetup } from '@workforce/protocol'
import { useAgentOptions, useChangeAgent, useSetup } from '../../api/queries.ts'
import { later } from '../../parts/later.tsx'
import { Button } from '../../ui/Button.tsx'
import { errorText } from '../../ui/Empty.tsx'
import { Icon } from '../../ui/Icon.tsx'
import { MenuButton } from '../../ui/Menu.tsx'
import { Notice } from '../../ui/Notice.tsx'
import { useModal } from '../../ui/useModal.ts'
import { Part, Row } from './Manage.tsx'
import css from './Manage.module.css'

const SHOWN = 5
/** `onManage` leads to where skills are taken away again. */
export function Knowledge({ s, onManage }: { s: AgentSetup; onManage: () => void }) {
  const o = useAgentOptions().data, { save, isPending, error } = useChangeAgent(s.id), [all, showAll] = useState(false), [writing, write] = useState(false)
  // Hermes describes its own tools as "name: what it does".
  const skills = s.allowed.map(text => { const p = o?.permissions.find(x => x.label === text), [, name, about] = p ? [] : /^([\w-]+): (.+)$/s.exec(text) ?? []; return { title: name?.replace(/_/g, ' ') ?? text, about: p?.detail ?? about } })
  const open = s.editable && !s.permissionsFixed, missing = open ? o?.permissions.filter(p => !s[p.key]) ?? [] : []
  return (
    <>
      {error ? <Notice kind="error">{errorText(error)}</Notice> : null}
      <Part title="Skills" action={missing.length ? <MenuButton label="Add a skill" end items={missing.map(p => ({ name: p.label, disabled: isPending, onChoose: () => void save({ [p.key]: true }).catch(() => {}) }))}>Add<Icon name="down" size={14} /></MenuButton> : open ? undefined : <button type="button" onClick={later(`Adding skills to ${s.name}`)}>Add</button>}
        under={open ? <p className={css.under}>It can use only what is listed here. <button type="button" onClick={onManage}>Manage skills</button></p> : skills.length > SHOWN && !all ? <p className={css.under}>{skills.length - SHOWN} more. <button type="button" onClick={() => showAll(true)}>Show all</button></p> : undefined}>
        {skills.length ? <div className={css.plain}>{(all || open ? skills : skills.slice(0, SHOWN)).map(k => <Row key={k.title} icon="book" title={k.title} about={k.about} />)}</div> : <p className={css.none}>No skills yet</p>}
      </Part>
      <Part title="References" action={<button type="button" onClick={later('Adding a reference')}>Add</button>}><p className={css.none}>No references yet</p></Part>
      <Part title="Profile">{s.instructions !== null && s.editable ? <Row icon="page" title={s.instructions.replace(/\s+/g, ' ') || 'What this Bot is and how it works'} onOpen={() => write(true)} /> : <Row icon="page" title={s.why ?? 'It is kept in Hermes'} />}</Part>
      <Part title="Rules">{s.never.length ? <div className={css.plain}><Row icon="shield" title="It can never get" about={s.never.join(', ')} /></div> : <p className={css.none}>No rules yet</p>}</Part>
      {writing && <Profile start={s} onClose={() => write(false)} />}
    </>
  )
}

/** The instructions of a Bot. They are the only text that Hermes gives it. */
function Profile({ start, onClose }: { start: AgentSetup; onClose: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null), dialog = useModal(field), id = useId(), now = useSetup(start.id).data ?? start, { save, isPending, error } = useChangeAgent(start.id)
  // What the user started from. A change from elsewhere must not replace what they type, nor be replaced unseen.
  const [from, setFrom] = useState(start), [text, type] = useState(start.instructions ?? ''), other = !isPending && now.instructions !== from.instructions
  if (now.digest !== from.digest && !other && !isPending) setFrom(now) // something else about it changed
  const words = text.trim(), ready = words && words !== from.instructions && !isPending && !other, close = () => { if (!isPending) onClose() }
  return (
    <dialog ref={dialog} className={css.profile} aria-labelledby={id} onCancel={e => { e.preventDefault(); close() }} onPointerDown={e => { if (e.target === dialog.current && words === from.instructions) close() }}>
      <form onSubmit={e => { e.preventDefault(); if (ready) save({ instructions: words, seen: from.digest }).then(onClose, () => {}) }}>
        <header><h2 id={id}>Profile</h2><button type="button" aria-label="Close" title="Close" disabled={isPending} onClick={close}><Icon name="close" size={18} /></button></header>
        <textarea ref={field} aria-label="Profile" placeholder="What this Bot is and how it works" maxLength={20_000} readOnly={isPending} value={text} onChange={e => type(e.target.value)} />
        {other ? <Notice kind="warning">The profile was changed somewhere else. <Button onClick={() => { setFrom(now); type(now.instructions ?? '') }}>Show the new version</Button></Notice> : error ? <Notice kind="error">{errorText(error)}</Notice> : null}
        <footer><Button disabled={isPending} onClick={close}>Cancel</Button><Button kind="primary" type="submit" disabled={!ready}>{isPending ? 'Saving…' : 'Save'}</Button></footer>
      </form>
    </dialog>
  )
}
